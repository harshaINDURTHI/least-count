import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { StatusBar } from 'expo-status-bar'
import { View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as ScreenOrientation from 'expo-screen-orientation'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './src/lib/supabase'
import { C, DEFAULT_PREFS, PrefsContext, Prefs } from './src/lib/themes'
import AuthScreen from './src/screens/AuthScreen'
import LobbyScreen from './src/screens/LobbyScreen'
import TableScreen from './src/screens/TableScreen'

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  const [roomId, setRoomId] = useState<string | null>(null)
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS)

  useEffect(() => {
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => {})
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
      <PrefsContext.Provider value={ctx}>
        <StatusBar hidden />
        <View style={{ flex: 1, backgroundColor: C.bg }}>
          {!ready ? null : !session ? <SafeAreaView style={{ flex: 1 }}><AuthScreen /></SafeAreaView>
            : roomId ? <TableScreen roomId={roomId} me={session.user.id} leave={() => enter(null)} />
            : <SafeAreaView style={{ flex: 1 }}><LobbyScreen me={session.user.id} enter={enter} /></SafeAreaView>}
        </View>
      </PrefsContext.Provider>
    </SafeAreaProvider>
  )
}
