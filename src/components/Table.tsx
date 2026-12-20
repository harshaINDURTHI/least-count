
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
  turn_seconds: number
  turn_started_at: string | null
  round: number
  joker: string | null
  pile: string[]
  deck_count: number
  show_limit: number
  result: any
}

type Player = {
  user_id: string
  name: string
  seat: number
  card_count: number
  out: boolean
  dropped: boolean
  next_round_ready: boolean
}

export default function Table({
  roomId,
  me,
  leave,
  isAdmin,
  onAdmin
}: {
  roomId: string
  me: string
  leave: () => void
  isAdmin: boolean
  onAdmin: () => void
}) {
  const [room, setRoom] = useState<Room | null>(null)
  const [players, setPlayers] = useState<Player[]>([])
  const [scores, setScores] = useState<Record<string, number>>({})
  const [hand, setHand] = useState<string[]>([])
  const [sel, setSel] = useState<number[]>([])
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [clockNow, setClockNow] = useState(Date.now)
  const handKey = hand.join(',')
  const timeoutAttempt = useRef('')
  const turnSeconds = room?.turn_seconds ?? 60
  const turnStartedAt = room?.turn_started_at ? Date.parse(room.turn_started_at) : NaN
  const turnSecondsLeft = Number.isFinite(turnStartedAt)
    ? Math.max(0, Math.ceil((turnStartedAt + turnSeconds * 1000 - clockNow) / 1000))
    : turnSeconds
  const turnKey = room?.turn_started_at && room.turn ? `${room.turn}:${room.turn_started_at}` : ''

  const leaveRef = useRef(leave)
  leaveRef.current = leave

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('room_snapshot', { p_room: roomId })
    if (error) {
      setErr(error.message)
      return
    }
    if (!data) {
      leaveRef.current()
      return
    }
    const snapshot = data as { room: Room; players: Player[]; hand: string[]; scores: Record<string, number> }
    setRoom(snapshot.room)
    setPlayers(snapshot.players)
    setHand(snapshot.hand)
    setScores(snapshot.scores)
    setErr('')
  }, [roomId])

  useEffect(() => { setSel([]) }, [handKey])

  useEffect(() => {
    void load()
    let timer: ReturnType<typeof setTimeout> | null = null
    let hasSubscribed = false
    const scheduleLoad = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => { timer = null; void load() }, 120)
    }
    const ch = supabase.channel('room-' + roomId)

    for (const [table, filter] of [
      ['rooms', `id=eq.${roomId}`],
      ['room_players', `room_id=eq.${roomId}`],
      ['hands', `room_id=eq.${roomId}`],
      ['scores', `room_id=eq.${roomId}`]
    ]) {
      ch.on(
        'postgres_changes',
        {
          event: '*',
          schema: 'least_count',
          table,
          filter
        },
        scheduleLoad
      )
    }

    ch.subscribe(status => {
      if (status === 'SUBSCRIBED') {
        if (hasSubscribed) scheduleLoad()
        hasSubscribed = true
      }
    })
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void load()
    }
    window.addEventListener('focus', onVisibilityChange)
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      if (timer) clearTimeout(timer)
      window.removeEventListener('focus', onVisibilityChange)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      supabase.removeChannel(ch)
    }
  }, [load, roomId])

  useEffect(() => {
    if (room?.status !== 'playing') return
    const timer = setInterval(() => setClockNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [room?.status, room?.turn_started_at])

  useEffect(() => {
    if (!room || room.status !== 'playing' || !turnKey || turnSecondsLeft > 0) return
    if (timeoutAttempt.current === turnKey) return
    timeoutAttempt.current = turnKey
    let cancelled = false
    let retryTimer: ReturnType<typeof setTimeout> | null = null
    let errorShown = false
    const expireTurn = async () => {
      if (cancelled) return
      try {
        const { data, error } = await supabase.rpc('timeout_turn', { p_room: roomId })
        if (cancelled) return
        if (error) {
          if (!errorShown) setErr(error.message)
          errorShown = true
          retryTimer = setTimeout(() => void expireTurn(), 5000)
        } else if (data === false) {
          retryTimer = setTimeout(() => void expireTurn(), 1000)
        } else {
          void load()
        }
      } catch (error) {
        if (cancelled) return
        if (!errorShown) setErr(error instanceof Error ? error.message : 'The timed-out turn could not be completed.')
        errorShown = true
        retryTimer = setTimeout(() => void expireTurn(), 5000)
      }
    }
    void expireTurn()
    return () => {
      cancelled = true
      if (retryTimer) clearTimeout(retryTimer)
    }
  }, [load, room?.status, room?.turn, roomId, turnKey, turnSecondsLeft])

  const rpc = async (fn: string, args: object): Promise<boolean> => {
    if (busy) return false
    setBusy(true)
    setErr('')
    try {
      const { error } = await supabase.rpc(fn, args)
      setErr(error?.message ?? '')
      return !error
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'That action could not be completed. Try again.')
      return false
    } finally {
      setBusy(false)
    }
  }

  if (!room) {
    return (
      <main className="table-loading" role="status">
        <div className="brand-mark" aria-hidden="true">LC</div>
        <p>{err ? 'The table could not be reached.' : 'Rejoining your table…'}</p>
        {err && <><p className="err" role="alert">{err}</p><button onClick={() => void load()}>Try again</button></>}
      </main>
    )
  }

  const j = room.joker
  const myTurn = room.turn === me && room.status === 'playing'
  const mePlayer = players.find(p => p.user_id === me)
  const spectating = !!mePlayer && (mePlayer.out || (room.status === 'playing' && mePlayer.dropped))
  const myReady = players.find(p => p.user_id === me)?.next_round_ready ?? false
  const canChoose = room.status === 'ended' || !mePlayer?.out
  const votePlayers = room.status === 'ended' ? players : players.filter(p => !p.out)
  const readyCount = votePlayers.filter(p => p.next_round_ready).length
  const allReady = votePlayers.length > 0 && readyCount === votePlayers.length
  const enoughPlayers = players.filter(p => !p.out).length >= 2
  const canStart = allReady && enoughPlayers

  const name = (id: string) =>
    players.find(p => p.user_id === id)?.name
    ?? room.result?.left_players?.find((p: { user_id: string; name: string }) => p.user_id === id)?.name
    ?? '?'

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

  const handleExitRoom = async () => {
    if (await rpc('exit_room', { p_room: roomId })) leave()
  }

  const top = room.pile[room.pile.length - 1]

  const canDrop =
    !!top &&
    sel.length > 0 &&
    sel.every(i => rank(hand[i]) === rank(top))

  return (
    <div className="table">

      {/* Header */}
      <header>
        {(room.status === 'playing' || room.status === 'lobby') && (
          <button className="quiet-button" onClick={() => void handleExitRoom()}>
            Exit room
          </button>
        )}

        <span>
          Room <b className="code">{room.code}</b>
          {' '}· Round {room.round}
        </span>
        {isAdmin && <button onClick={onAdmin}>Admin</button>}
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

              <span>{p.out || p.dropped ? 'Watching' : `${p.card_count} cards`}</span>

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
              disabled={players.length < 2 || busy}
              onClick={() =>
                rpc('start_game', { p_room: roomId })
              }
            >
              Deal 7 cards and start
            </button>
          ) : (
            <p className="sub" aria-live="polite">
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
      {(room.status === 'finished' || room.status === 'ended') && room.result && (
        <div className="panel result">

          <h2>
            {room.result.game_over
              ? `${(room.result.game_winners ?? []).map(name).join(' & ')} won the game`
              : room.result.winners?.length
                ? `${room.result.winners.map(name).join(' & ')} won the round`
                : 'The round ended in a tie'}
          </h2>

          {players.map(p => (
            <div key={p.user_id} className="res">
              <div className="result-player">
                <b>{p.name}{p.user_id === me ? ' (you)' : ''}</b>
                <span className={`result-choice${p.next_round_ready ? ' selected' : ''}`}>
                  {p.out ? 'SPECTATING' : p.next_round_ready ? 'CONTINUE' : 'CHOOSE'}
                </span>
              </div>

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
                {p.out ? 'Sitting out' : `${room.result.totals[p.user_id] ?? 0} pts → +${room.result.added[p.user_id] ?? 0}`}
                {' '}(score {scores[p.user_id] ?? 0})
              </span>

            </div>
          ))}

          <div className="result-controls">
            <p className="result-readiness" aria-live="polite">
              {room.status === 'ended'
                ? `${readyCount} of ${players.length} players chose whether to join or spectate.`
                : `${readyCount} of ${votePlayers.length} active players are ready.`}
            </p>
            {canChoose ? (
              <>
                <div className="result-choices">
                  <button
                    className="continue-choice"
                    disabled={busy || (myReady && !mePlayer?.out)}
                    onClick={() => void rpc('set_next_round_choice', { p_room: roomId, p_choice: 'continue' })}
                  >
                    {room.status === 'ended' && mePlayer?.out ? 'Join new game' : myReady ? 'Continuing' : 'Continue'}
                  </button>
                  <button
                    className="quit-choice"
                    disabled={busy || (myReady && !!mePlayer?.out)}
                    onClick={async () => {
                      if (await rpc('set_next_round_choice', { p_room: roomId, p_choice: 'quit' })) void load()
                    }}
                  >
                    Quit
                  </button>
                </div>
                <p className="result-readiness">Quit keeps you in the room as a no-penalty spectator. Exit room leaves completely.</p>
              </>
            ) : (
              <p className="sub">You’re spectating the rest of this game.</p>
            )}
            <button className="quiet-button" disabled={busy} onClick={() => void handleExitRoom()}>Exit room</button>
            {!enoughPlayers
              ? <p className="sub">At least two players must remain to continue.</p>
              : room.host === me
                ? <button className="gold" disabled={busy || !canStart} onClick={() => void rpc('start_game', { p_room: roomId })}>
                    {room.status === 'ended' ? 'Start a new game' : 'Deal next round'}
                  </button>
                : <p className="sub" aria-live="polite">
                    {allReady ? 'Waiting for the host to deal.' : 'The host can deal after everyone responds.'}
                  </p>}
          </div>
          {room.result.game_over && room.host === me && (
            <p className="sub">Starting a new game will begin a fresh score.</p>
          )}

        </div>
      )}

      {/* Turn status */}
      {room.status === 'playing' && (
        <p className="status">
          {spectating
            ? `Watching ${room.turn ? name(room.turn) : 'the game'} · ${turnSecondsLeft}s`
            : myTurn
            ? `Your turn (${turnSecondsLeft}s): select cards of one rank, then draw or drop.`
            : `Waiting for ${room.turn ? name(room.turn) : '…'} · ${turnSecondsLeft}s`}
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
            disabled={!sel.length || busy}
            onClick={() => play('deck')}
          >
            Discard and draw from deck
          </button>

          <button
            disabled={!sel.length || !room.pile.length || busy}
            onClick={() => play('pile')}
          >
            Discard and take open card
          </button>

          <button
            disabled={!canDrop || busy}
            onClick={() => play('none')}
          >
            Drop matching card, no draw
          </button>

          <button
            disabled={total(hand, j) > room.show_limit || busy}
            onClick={() =>
              rpc('show_hand', { p_room: roomId })
            }
          >
            Show ({room.show_limit} or fewer)
          </button>

        </div>
      )}

      {/* Error */}
      {err && <p className="err table-error" role="alert" aria-live="assertive">{err}</p>}

    </div>
  )
}
