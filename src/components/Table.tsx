
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { rank, total } from '../lib/cards'
import Card from './Card'

type Room = {
  id: string
  code: string
  host: string
  status: string
  turn: string | null
  round: number
  joker: string | null
  pile: string[]
  deck_count: number
  result: any
}

type Player = {
  user_id: string
  name: string
  seat: number
  card_count: number
}

export default function Table({
  roomId,
  me,
  leave
}: {
  roomId: string
  me: string
  leave: () => void
}) {
  const [room, setRoom] = useState<Room | null>(null)
  const [players, setPlayers] = useState<Player[]>([])
  const [scores, setScores] = useState<Record<string, number>>({})
  const [hand, setHand] = useState<string[]>([])
  const [sel, setSel] = useState<number[]>([])
  const [err, setErr] = useState('')

  const leaveRef = useRef(leave)
  leaveRef.current = leave

  const load = useCallback(async () => {
    const [r, p, h, s] = await Promise.all([
      supabase
        .from('rooms')
        .select('*')
        .eq('id', roomId)
        .maybeSingle(),

      supabase
        .from('room_players')
        .select('*')
        .eq('room_id', roomId)
        .order('seat'),

      supabase
        .from('hands')
        .select('cards')
        .eq('room_id', roomId)
        .eq('user_id', me)
        .maybeSingle(),

      supabase
        .from('scores')
        .select('user_id,score')
        .eq('room_id', roomId)
    ])

    if (!r.error && !r.data) {
      leaveRef.current()
      return
    }

    if (r.data) setRoom(r.data as Room)

    setPlayers((p.data ?? []) as Player[])
    setHand((h.data?.cards ?? []) as string[])

    setScores(
      Object.fromEntries(
        (s.data ?? []).map((x: any) => [x.user_id, x.score])
      )
    )

    setSel([])
  }, [roomId, me])

  useEffect(() => {
    load()

    const ch = supabase.channel('room-' + roomId)

    for (const [table, filter] of [
      ['rooms', `id=eq.${roomId}`],
      ['room_players', `room_id=eq.${roomId}`],
      ['hands', `room_id=eq.${roomId}`]
    ]) {
      ch.on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table,
          filter
        },
        load
      )
    }

    ch.subscribe()

    const t = setInterval(load, 10000)

    return () => {
      supabase.removeChannel(ch)
      clearInterval(t)
    }
  }, [load, roomId])

  const rpc = async (fn: string, args: object) => {
    const { error } = await supabase.rpc(fn, args)

    setErr(error?.message ?? '')

    if (!error) load()
  }

  if (!room) {
    return <div className="panel">Loading room…</div>
  }

  const j = room.joker
  const myTurn = room.turn === me && room.status === 'playing'

  const name = (id: string) =>
    players.find(p => p.user_id === id)?.name ?? '?'

  const toggle = (i: number) => {
    setSel(s =>
      s.includes(i)
        ? s.filter(x => x !== i)
        : [...s, i]
    )
  }

  const play = (source: 'deck' | 'pile' | 'none') =>
    rpc('play_turn', {
      p_room: roomId,
      p_idx: sel,
      p_source: source
    })

  const top = room.pile[room.pile.length - 1]

  const canDrop =
    !!top &&
    sel.length > 0 &&
    sel.every(i => rank(hand[i]) === rank(top))

  return (
    <div className="table">

      {/* Header */}
      <header>
        <button className="link" onClick={leave}>
          Leave
        </button>

        <span>
          Room <b className="code">{room.code}</b>
          {' '}· Round {room.round}
        </span>
      </header>

      {/* Other players */}
      <div className="seats">
        {players
          .filter(p => p.user_id !== me)
          .map(p => (
            <div
              key={p.user_id}
              className={`seat${room.turn === p.user_id ? ' turn' : ''}`}
            >
              <b>{p.name}</b>

              <span>{p.card_count} cards</span>

              <div className="mini">
                {Array.from(
                  { length: p.card_count },
                  (_, i) => (
                    <Card key={i} back small />
                  )
                )}
              </div>
            </div>
          ))}
      </div>

      {/* Lobby */}
      {room.status === 'lobby' && (
        <div className="panel">
          <p>
            {players.length} / 6 players:{' '}
            {players.map(p => p.name).join(', ')}
          </p>

          <p className="sub">
            Share the room code {room.code} with your friends.
          </p>

          {room.host === me ? (
            <button
              className="gold"
              disabled={players.length < 2}
              onClick={() =>
                rpc('start_game', { p_room: roomId })
              }
            >
              Deal 7 cards and start
            </button>
          ) : (
            <p className="sub">
              Waiting for the host to start.
            </p>
          )}
        </div>
      )}

      {/* Centre table: Joker, Deck and Open Card */}
      {room.status !== 'lobby' && (
        <div className="center">

          {/* Joker */}
          {/* <div className="table-pile">
            <Card c="XJ" joker />
            <small>Joker</small>
          </div> */}
          {/* Joker indicator - normal playing card appearance */}
          <div className="table-pile">
          {j && <Card c={`${j}S`} zero />}
          <small>Joker</small>
          </div>

          {/* Draw deck */}
          <div className="table-pile">
            <Card back />
            <small>{room.deck_count} in deck</small>
          </div>

          {/* Open discard card */}
          <div className="table-pile">
            {top ? (
              <Card
                c={top}
                zero={rank(top) === j}
              />
            ) : (
              <Card back />
            )}

            <small>Open card</small>
          </div>

        </div>
      )}

      {/* Game result */}
      {room.status === 'finished' && room.result && (
        <div className="panel result">

          <h2>
            {room.result.winners.map(name).join(' & ')}
            {' '}won the round
          </h2>

          {players.map(p => (
            <div key={p.user_id} className="res">

              <b>{p.name}</b>

              <span>
                {(room.result.hands[p.user_id] ?? []).map(
                  (c: string, i: number) => (
                    <Card
                      key={i}
                      c={c}
                      small
                      zero={rank(c) === j}
                    />
                  )
                )}
              </span>

              <span>
                {room.result.totals[p.user_id]}
                {' '}→ +{room.result.added[p.user_id]}
                {' '}(total {scores[p.user_id] ?? 0})
              </span>

            </div>
          ))}

          {room.host === me && (
            <button
              className="gold"
              onClick={() =>
                rpc('start_game', { p_room: roomId })
              }
            >
              Deal next round
            </button>
          )}

        </div>
      )}

      {/* Turn status */}
      {room.status === 'playing' && (
        <p className="status">
          {myTurn
            ? 'Your turn: select cards of one rank, then draw or drop.'
            : `Waiting for ${room.turn ? name(room.turn) : '…'}`}
        </p>
      )}

      {/* My cards */}
      <div className="hand">
        {hand.map((c, i) => (
          <Card
            key={i + c}
            c={c}
            zero={rank(c) === j}
            sel={sel.includes(i)}
            onClick={myTurn ? () => toggle(i) : undefined}
          />
        ))}
      </div>

      {/* Score */}
      {room.status === 'playing' && (
        <p className="sub">
          Your hand: {total(hand, j)} points
          {' '}· Your score: {scores[me] ?? 0}
        </p>
      )}

      {/* Game actions */}
      {myTurn && (
        <div className="row">

          <button
            className="gold"
            disabled={!sel.length}
            onClick={() => play('deck')}
          >
            Discard and draw from deck
          </button>

          <button
            disabled={!sel.length || !room.pile.length}
            onClick={() => play('pile')}
          >
            Discard and take open card
          </button>

          <button
            disabled={!canDrop}
            onClick={() => play('none')}
          >
            Drop matching card, no draw
          </button>

          <button
            disabled={total(hand, j) > 10}
            onClick={() =>
              rpc('show_hand', { p_room: roomId })
            }
          >
            Show (10 or fewer)
          </button>

        </div>
      )}

      {/* Error */}
      {err && <p className="err">{err}</p>}

    </div>
  )
}
