import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { StatusBar } from 'expo-status-bar'
import { Platform, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as ScreenOrientation from 'expo-screen-orientation'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './src/lib/supabase'
import { AppThemeContext, appColorsFromSettings, DEFAULT_APP_THEME, DEFAULT_PREFS, isHexColor, PrefsContext, Prefs } from './src/lib/themes'
import AuthScreen from './src/screens/AuthScreen'
import LobbyScreen from './src/screens/LobbyScreen'
import TableScreen from './src/screens/TableScreen'

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  const [roomId, setRoomId] = useState<string | null>(null)
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS)
  const [appTheme, setAppTheme] = useState(DEFAULT_APP_THEME)
  const appColors = useMemo(() => appColorsFromSettings(appTheme), [appTheme])

  useEffect(() => {
    ;(async () => {
      const [p, r] = await Promise.all([AsyncStorage.getItem('lc-prefs'), AsyncStorage.getItem('lc-room')])
      if (p) setPrefsState({ ...DEFAULT_PREFS, ...JSON.parse(p) })
      setRoomId(r)
      const { data } = await supabase.auth.getSession()
      setSession(data.session); setReady(true)
    })()
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (Platform.OS === 'web') return
    const orientation = session
      ? ScreenOrientation.OrientationLock.LANDSCAPE
      : ScreenOrientation.OrientationLock.PORTRAIT
    ScreenOrientation.lockAsync(orientation).catch(error => {
      console.warn('Unable to set screen orientation', error)
    })
  }, [session])

  useEffect(() => {
    if (!session) {
      setAppTheme(DEFAULT_APP_THEME)
      return
    }
    let active = true
    const applyRow = (row: { app_background?: unknown; app_accent?: unknown } | null) => {
      if (!active) return
      if (!row || !isHexColor(row.app_background) || !isHexColor(row.app_accent)) {
        console.warn('The shared app theme settings are missing or invalid.')
        return
      }
      setAppTheme({ background: row.app_background, accent: row.app_accent })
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
          console.warn('Unable to load the shared app theme', error.message)
          return
        }
        applyRow(data)
      } catch (error) {
        if (active) console.warn('Unable to load the shared app theme', error)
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
          console.warn('Unable to subscribe to shared app theme updates', status)
        }
      })
    return () => {
      active = false
      void supabase.removeChannel(channel)
    }
  }, [session?.user.id])

  const setPrefs = useCallback((patch: Partial<Prefs>) => {
    setPrefsState(old => { const n = { ...old, ...patch }; AsyncStorage.setItem('lc-prefs', JSON.stringify(n)); return n })
  }, [])
  const ctx = useMemo(() => ({ prefs, setPrefs }), [prefs, setPrefs])
  const enter = useCallback((id: string | null) => {
    setRoomId(id)
    if (id) AsyncStorage.setItem('lc-room', id); else AsyncStorage.removeItem('lc-room')
  }, [])

  return (
    <SafeAreaProvider>
      <AppThemeContext.Provider value={appColors}>
      <PrefsContext.Provider value={ctx}>
        <StatusBar hidden />
        <View style={{ flex: 1, backgroundColor: appColors.bg }}>
          {!ready ? null : !session ? <SafeAreaView style={{ flex: 1 }}><AuthScreen /></SafeAreaView>
            : roomId ? <TableScreen roomId={roomId} me={session.user.id} leave={() => enter(null)} />
            : <SafeAreaView style={{ flex: 1 }}><LobbyScreen me={session.user.id} enter={enter} /></SafeAreaView>}
        </View>
      </PrefsContext.Provider>
      </AppThemeContext.Provider>
    </SafeAreaProvider>
  )
}
