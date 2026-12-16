import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
export default function Lobby({ me, enter }: { me: string; enter: (id: string) => void }) {
  const [code, setCode] = useState(''); const [err, setErr] = useState('')
  const [prof, setProf] = useState<{ username: string; games: number; wins: number } | null>(null)
  const [board, setBoard] = useState<{ username: string; wins: number; games: number }[]>([])
  useEffect(() => {
    supabase.from('profiles').select('username,games,wins').eq('id', me).single().then(r => setProf(r.data))
    supabase.from('profiles').select('username,games,wins').order('wins', { ascending: false }).limit(10).then(r => setBoard(r.data ?? []))
  }, [me])
  const go = async (fn: string, args: object) => {
    const { data, error } = await supabase.rpc(fn, args)
    if (error) setErr(error.message); else enter(data as string)
  }
  return (
    <div className="panel lobby">
      <h1>Welcome{prof ? `, ${prof.username}` : ''}</h1>
      {prof && <p className="sub">{prof.wins} wins from {prof.games} rounds</p>}
      <button className="gold" onClick={() => go('create_room', {})}>Create a room</button>
      <div className="row">
        <input placeholder="Room code" maxLength={5} value={code} onChange={e => setCode(e.target.value.toUpperCase())} />
        <button onClick={() => go('join_room', { p_code: code })}>Join room</button>
      </div>
      {err && <p className="err">{err}</p>}
      <h2>Leaderboard</h2>
      <ol className="board">{board.map(b => <li key={b.username}><span>{b.username}</span><span>{b.wins} wins · {b.games} rounds</span></li>)}</ol>
      <button className="link" onClick={() => supabase.auth.signOut()}>Sign out</button>
    </div>
  )
}
