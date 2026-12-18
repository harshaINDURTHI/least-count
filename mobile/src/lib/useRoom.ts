import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import type { Player, Room } from './types'

export function useRoom(roomId: string, me: string, onGone: () => void, skip = false) {
  const [room, setRoom] = useState<Room | null>(null)
  const [players, setPlayers] = useState<Player[]>([])
  const [scores, setScores] = useState<Record<string, number>>({})
  const [hand, setHand] = useState<string[]>([])
  const gone = useRef(onGone); gone.current = onGone

  const load = useCallback(async () => {
    const [r, p, h, s] = await Promise.all([
      supabase.from('rooms').select('*').eq('id', roomId).maybeSingle(),
      supabase.from('room_players').select('*').eq('room_id', roomId).order('seat'),
      supabase.from('hands').select('cards').eq('room_id', roomId).eq('user_id', me).maybeSingle(),
      supabase.from('scores').select('user_id,score').eq('room_id', roomId),
    ])
    if (!r.error && !r.data) { gone.current(); return }
    if (r.data) setRoom(r.data as Room)
    setPlayers((p.data ?? []) as Player[])
    setHand((h.data?.cards ?? []) as string[])
    setScores(Object.fromEntries((s.data ?? []).map((x: any) => [x.user_id, x.score])))
  }, [roomId, me])

  useEffect(() => {
    if (skip) return
    load()
    const ch = supabase.channel('room-' + roomId)
    for (const [table, filter] of [['rooms', `id=eq.${roomId}`], ['room_players', `room_id=eq.${roomId}`], ['hands', `room_id=eq.${roomId}`], ['scores', `room_id=eq.${roomId}`]])
      ch.on('postgres_changes', { event: '*', schema: 'public', table, filter }, load)
    ch.subscribe()
    const t = setInterval(load, 8000)   // safety net if a realtime event is missed
    return () => { supabase.removeChannel(ch); clearInterval(t) }
  }, [load, roomId, skip])

  return { room, players, scores, hand, reload: load }
}
