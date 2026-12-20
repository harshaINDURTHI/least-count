import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import Auth from './components/Auth'
import Lobby from './components/Lobby'
import Table from './components/Table'
import AdminDashboard from './components/AdminDashboard'
import { applyAppTheme, DEFAULT_APP_THEME, isHexColor, type AppThemeSettings } from './lib/appTheme'
export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  const [roomId, setRoomId] = useState<string | null>(localStorage.getItem('lc-room'))
  const [isAdmin, setIsAdmin] = useState(false)
  const [adminOpen, setAdminOpen] = useState(false)
  const [adminCheckError, setAdminCheckError] = useState('')
  const [appTheme, setAppTheme] = useState<AppThemeSettings>(DEFAULT_APP_THEME)
  const [appThemeError, setAppThemeError] = useState('')
  const userId = session?.user.id
  useEffect(() => {
    supabase.auth.getSession().then(r => { setSession(r.data.session); setReady(true) })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  useEffect(() => {
    let active = true
    setAdminOpen(false)
    setIsAdmin(false)
    if (!userId) {
      setAdminCheckError('')
      return
    }
    const checkAdmin = async () => {
      try {
        const { data, error } = await supabase.rpc('is_admin')
        if (!active) return
        setIsAdmin(!error && data === true)
        setAdminCheckError(error?.message ?? '')
      } catch (error) {
        if (!active) return
        setIsAdmin(false)
        setAdminCheckError(error instanceof Error ? error.message : 'The admin check could not be completed.')
      }
    }
    const refreshAdmin = () => {
      if (document.visibilityState === 'visible') void checkAdmin()
    }
    void checkAdmin()
    window.addEventListener('focus', refreshAdmin)
    document.addEventListener('visibilitychange', refreshAdmin)
    return () => {
      active = false
      window.removeEventListener('focus', refreshAdmin)
      document.removeEventListener('visibilitychange', refreshAdmin)
    }
  }, [userId])
  useEffect(() => {
    if (!userId) {
      setAppTheme(DEFAULT_APP_THEME)
      setAppThemeError('')
      return
    }
    let active = true
    const applyRow = (row: { app_background?: unknown; app_accent?: unknown } | null) => {
      if (!active) return
      if (!row || !isHexColor(row.app_background) || !isHexColor(row.app_accent)) {
        setAppThemeError('The shared theme settings are missing or invalid.')
        return
      }
      setAppTheme({ background: row.app_background, accent: row.app_accent })
      setAppThemeError('')
    }
    const loadTheme = async () => {
      try {
        const { data, error } = await supabase
          .from('app_settings')
          .select('app_background, app_accent')
          .eq('id', true)
          .single()
        if (!active) return
        if (error) {
          setAppThemeError(error.message)
          return
        }
        applyRow(data)
      } catch (error) {
        if (active) setAppThemeError(error instanceof Error ? error.message : 'The shared theme could not be loaded.')
      }
    }
    void loadTheme()
    const channel = supabase
      .channel('shared-app-theme')
      .on('postgres_changes', { event: 'UPDATE', schema: 'least_count', table: 'app_settings' }, payload => {
        applyRow(payload.new as { app_background?: unknown; app_accent?: unknown })
      })
      .subscribe(status => {
        if (!active) return
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setAppThemeError('Live app theme updates are unavailable. Refresh to reconnect.')
        }
      })
    return () => {
      active = false
      void supabase.removeChannel(channel)
    }
  }, [userId])
  useEffect(() => { applyAppTheme(appTheme) }, [appTheme])
  const enter = (id: string | null) => { setRoomId(id); id ? localStorage.setItem('lc-room', id) : localStorage.removeItem('lc-room') }
  if (!ready) return <div className="app-loading" role="status">Setting the table…</div>
  if (!session) return <Auth />
  if (adminOpen && isAdmin) return (
    <>
      {appThemeError && <p className="admin-role-warning" role="status">Shared app theme unavailable: {appThemeError}</p>}
      <AdminDashboard me={session.user.id} appTheme={appTheme} onAppThemeChange={setAppTheme} onExit={() => setAdminOpen(false)} />
    </>
  )
  return (
    <>
      {adminCheckError && (
        <p className="admin-role-warning" role="status">
          Admin access could not be checked: {adminCheckError}
        </p>
      )}
      {appThemeError && <p className="admin-role-warning" role="status">Shared app theme unavailable: {appThemeError}</p>}
      {roomId
        ? <Table roomId={roomId} me={session.user.id} leave={() => enter(null)} isAdmin={isAdmin} onAdmin={() => setAdminOpen(true)} />
        : <Lobby me={session.user.id} enter={enter} isAdmin={isAdmin} onAdmin={() => setAdminOpen(true)} />}
    </>
  )
}
