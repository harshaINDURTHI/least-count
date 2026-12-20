import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { supabase } from './supabase'
import type { Player, Room } from './types'

type RoomSnapshot = {
  room: Room | null
  players: Player[]
  hand: string[]
  scores: Record<string, number>
}

export function useRoom(roomId: string, me: string, onGone: () => void, skip = false) {
  const [room, setRoom] = useState<Room | null>(null)
  const [players, setPlayers] = useState<Player[]>([])
  const [scores, setScores] = useState<Record<string, number>>({})
  const [hand, setHand] = useState<string[]>([])
  const [loadError, setLoadError] = useState('')
  const gone = useRef(onGone); gone.current = onGone

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('room_snapshot', { p_room: roomId })
    if (error) {
      setLoadError(error.message)
      return
    }
    if (!data) { gone.current(); return }
    const snapshot = data as RoomSnapshot
    setRoom(snapshot.room)
    setPlayers(snapshot.players)
    setHand(snapshot.hand)
    setScores(snapshot.scores)
    setLoadError('')
  }, [roomId])

  useEffect(() => {
    if (skip) return
    void load()
    let timer: ReturnType<typeof setTimeout> | null = null
    const scheduleLoad = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => { timer = null; void load() }, 120)
    }
    const ch = supabase.channel('room-' + roomId)
    for (const [table, filter] of [['rooms', `id=eq.${roomId}`], ['room_players', `room_id=eq.${roomId}`], ['hands', `room_id=eq.${roomId}`], ['scores', `room_id=eq.${roomId}`]])
      ch.on('postgres_changes', { event: '*', schema: 'least_count', table, filter }, scheduleLoad)
    let hasSubscribed = false
    ch.subscribe(status => {
      if (status === 'SUBSCRIBED') {
        if (hasSubscribed) scheduleLoad()
        hasSubscribed = true
      }
    })
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void load() })
    return () => {
      if (timer) clearTimeout(timer)
      subscription.remove()
      supabase.removeChannel(ch)
    }
  }, [load, roomId, skip])

  return { room, players, scores, hand, reload: load, loadError }
}
