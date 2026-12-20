import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from '../lib/supabase'

type Props = {
  me: string
  enter: (id: string) => void
  isAdmin: boolean
  onAdmin: () => void
}

export default function Lobby({ me, enter, isAdmin, onAdmin }: Props) {
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')
  const [loadError, setLoadError] = useState('')
  const [prof, setProf] = useState<{ username: string; games: number; wins: number } | null>(null)
  const [board, setBoard] = useState<{ username: string; wins: number; games: number }[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [showLimit, setShowLimit] = useState(10)
  const [turnSeconds, setTurnSeconds] = useState(60)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try {
      const { data, error } = await supabase.rpc('lobby_snapshot')
      if (error) {
        setLoadError(error.message)
        return
      }
      const snapshot = data as { profile: typeof prof; leaderboard: typeof board }
      setProf(snapshot.profile)
      setBoard(snapshot.leaderboard)
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Unable to load the lobby. Try again.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, me])

  const go = async (fn: string, args: object) => {
    if (busy) return
    setBusy(true)
    setErr('')
    try {
      const { data, error } = await supabase.rpc(fn, args)
      if (error) throw error
      enter(data as string)
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'That action could not be completed. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const join = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void go('join_room', { p_code: code })
  }

  return (
    <main className="lobby-page">
      <header className="lobby-nav">
        <div className="lobby-wordmark">
          <span className="brand-mark" aria-hidden="true">LC</span>
          <span>LEAST COUNT</span>
        </div>
        <div className="lobby-nav-actions">
          {isAdmin && <button className="admin-entry" onClick={onAdmin}>Admin dashboard</button>}
          <button className="quiet-button" onClick={() => void supabase.auth.signOut()}>Sign out</button>
        </div>
      </header>

      <section className="lobby-welcome">
        <p className="eyebrow">YOUR PRIVATE CARD ROOM</p>
        <h1>{prof ? `Welcome, ${prof.username}` : 'Welcome to the table'}</h1>
        <p className="sub">
          {prof ? `${prof.wins} round wins · ${prof.games} rounds played` : 'Bring your friends. We’ll handle the cards.'}
        </p>
      </section>

      <div className="lobby-grid">
        <section className="room-card host-card">
          <span className="card-kicker">01 · HOST</span>
          <h2>Start a new table</h2>
          <p>Choose your table settings, invite friends, and deal when everyone is ready.</p>
          <fieldset className="table-rules">
            <legend>Table rules</legend>
            <div className="show-limit-row">
              <span id="show-limit-label">SHOW value</span>
              <div className="show-limit-control">
                <button type="button" aria-label="Decrease SHOW value" disabled={showLimit <= 7} onClick={() => setShowLimit(value => Math.max(7, value - 1))}>−</button>
                <output aria-labelledby="show-limit-label" aria-live="polite">{showLimit}</output>
                <button type="button" aria-label="Increase SHOW value" disabled={showLimit >= 10} onClick={() => setShowLimit(value => Math.min(10, value + 1))}>+</button>
              </div>
            </div>
            <p>Call SHOW with this many hand points or fewer.</p>
            <div className="show-limit-row turn-timer-row">
              <span id="turn-timer-label">Turn timer</span>
              <div className="show-limit-control">
                <button type="button" aria-label="Decrease turn timer" disabled={turnSeconds <= 10} onClick={() => setTurnSeconds(value => Math.max(10, value - 5))}>−</button>
                <output aria-labelledby="turn-timer-label" aria-live="polite">{turnSeconds}s</output>
                <button type="button" aria-label="Increase turn timer" disabled={turnSeconds >= 60} onClick={() => setTurnSeconds(value => Math.min(60, value + 5))}>+</button>
              </div>
            </div>
            <p>If time runs out, draw one card and pass your turn.</p>
          </fieldset>
          <button className="gold" disabled={busy} onClick={() => void go('create_room', { p_show_limit: showLimit, p_turn_seconds: turnSeconds })}>
            {busy ? 'Opening table…' : 'Create a room'}
          </button>
        </section>

        <section className="room-card join-card">
          <span className="card-kicker">02 · JOIN</span>
          <h2>Meet your friends</h2>
          <p>Enter the five-character room code shared by your host.</p>
          <form className="join-form" onSubmit={join}>
            <label htmlFor="room-code">Room code</label>
            <div className="join-controls">
              <input
                id="room-code"
                aria-describedby={err ? 'lobby-error' : undefined}
                autoComplete="off"
                maxLength={5}
                value={code}
                onChange={event => setCode(event.target.value.toUpperCase())}
              />
              <button disabled={busy || code.trim().length !== 5} type="submit">
                {busy ? 'Joining…' : 'Join room'}
              </button>
            </div>
          </form>
        </section>

        <section className="leaderboard-card">
          <div className="leaderboard-heading">
            <div>
              <span className="card-kicker">AROUND THE TABLE</span>
              <h2>Top players</h2>
            </div>
            <span className="leaderboard-note">Round wins</span>
          </div>
          {loading ? (
            <p className="lobby-empty" role="status">Setting the table…</p>
          ) : loadError ? (
            <p className="lobby-empty" role="status">Leaderboard unavailable right now.</p>
          ) : board.length ? (
            <ol className="board">
              {board.map((player, index) => (
                <li key={player.username} className={player.username === prof?.username ? 'current-player' : ''}>
                  <span className="board-rank">{String(index + 1).padStart(2, '0')}</span>
                  <span className="board-name">{player.username}{player.username === prof?.username ? ' · you' : ''}</span>
                  <span className="board-score">{player.wins}<small> wins</small></span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="lobby-empty">No rounds played yet. This is your chance to set the pace.</p>
          )}
        </section>
      </div>

      {loadError && (
        <div className="lobby-error" id="lobby-error" role="alert">
          <span>{loadError}</span>
          <button className="quiet-button" onClick={() => void load()}>Retry loading</button>
        </div>
      )}
      {err && <p className="lobby-error" id="lobby-error" role="alert">{err}</p>}
      <footer className="lobby-footer">A good game is better together.</footer>
    </main>
  )
}
