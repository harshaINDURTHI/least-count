import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import Auth from './components/Auth'
import Lobby from './components/Lobby'
import Table from './components/Table'
export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  const [roomId, setRoomId] = useState<string | null>(localStorage.getItem('lc-room'))
  useEffect(() => {
    supabase.auth.getSession().then(r => { setSession(r.data.session); setReady(true) })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  const enter = (id: string | null) => { setRoomId(id); id ? localStorage.setItem('lc-room', id) : localStorage.removeItem('lc-room') }
  if (!ready) return null
  if (!session) return <Auth />
  if (roomId) return <Table roomId={roomId} me={session.user.id} leave={() => enter(null)} />
  return <Lobby me={session.user.id} enter={enter} />
}
