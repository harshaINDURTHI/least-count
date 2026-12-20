import { useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from '../lib/supabase'

export default function Auth() {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [username, setUsername] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    setMsg('')
    setBusy(true)
    try {
      const r = mode === 'in'
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password, options: { data: { username } } })
      if (r.error) setMsg(r.error.message)
      else if (mode === 'up' && !r.data.session) setMsg('Check your email to confirm your account, then sign in.')
    } catch (error) {
      setMsg(error instanceof Error ? error.message : 'Unable to reach the sign-in service. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth-screen">
      <div className="auth-brand" aria-label="Least Count">
        <span className="brand-mark" aria-hidden="true">LC</span>
        <span>LEAST COUNT</span>
      </div>
      <section className="auth-panel">
        <p className="eyebrow">PRIVATE TABLES · 2–6 PLAYERS</p>
        <h1>{mode === 'in' ? 'Welcome back' : 'Join the table'}</h1>
        <p className="sub">{mode === 'in' ? 'Sign in to pick up where your next game begins.' : 'Create an account to play with friends.'}</p>
        <form className="auth-form" onSubmit={submit}>
          {mode === 'up' && (
            <label>
              Player name
              <input autoComplete="nickname" value={username} onChange={e => setUsername(e.target.value)} />
            </label>
          )}
          <label>
            Email
            <input type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />
          </label>
          <label>
            Password
            <input type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} />
          </label>
          <button className="gold auth-submit" type="submit" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create account'}
          </button>
        </form>
        <button className="link auth-switch" type="button" disabled={busy} onClick={() => { setMsg(''); setMode(mode === 'in' ? 'up' : 'in') }}>
          {mode === 'in' ? 'New here? Create an account' : 'Already playing? Sign in'}
        </button>
        {msg && <p className="err auth-message" role="alert" aria-live="assertive">{msg}</p>}
      </section>
      <p className="auth-footnote">A quiet place for a good game with friends.</p>
    </main>
  )
}
