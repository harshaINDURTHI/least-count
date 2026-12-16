import { useState } from 'react'
import { supabase } from '../lib/supabase'
export default function Auth() {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [username, setUsername] = useState('')
  const [msg, setMsg] = useState('')
  const submit = async () => {
    setMsg('')
    const r = mode === 'in'
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password, options: { data: { username } } })
    if (r.error) setMsg(r.error.message)
    else if (mode === 'up' && !r.data.session) setMsg('Check your email to confirm your account, then sign in.')
  }
  return (
    <div className="panel auth">
      <h1>Least Count</h1>
      <p className="sub">Private card rooms for 2–6 friends.</p>
      {mode === 'up' && <input placeholder="Player name" value={username} onChange={e => setUsername(e.target.value)} />}
      <input placeholder="Email" type="email" value={email} onChange={e => setEmail(e.target.value)} />
      <input placeholder="Password" type="password" value={password} onChange={e => setPassword(e.target.value)} />
      <button className="gold" onClick={submit}>{mode === 'in' ? 'Sign in' : 'Create account'}</button>
      <button className="link" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>{mode === 'in' ? 'New here? Create an account' : 'Have an account? Sign in'}</button>
      {msg && <p className="err">{msg}</p>}
    </div>
  )
}
