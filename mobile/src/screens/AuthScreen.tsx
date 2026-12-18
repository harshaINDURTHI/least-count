import React, { useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { supabase } from '../lib/supabase'
import { C } from '../lib/themes'
import { Btn, Field } from '../components/ui'
import PlayingCard from '../components/PlayingCard'

export default function AuthScreen() {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [username, setUsername] = useState('')
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false)

  const submit = async () => {
    setMsg(''); setBusy(true)
    const r = mode === 'in'
      ? await supabase.auth.signInWithPassword({ email: email.trim(), password })
      : await supabase.auth.signUp({ email: email.trim(), password, options: { data: { username: username.trim() } } })
    setBusy(false)
    if (r.error) setMsg(r.error.message)
    else if (mode === 'up' && !r.data.session) setMsg('Check your email to confirm your account, then sign in.')
  }

  return (
    <ScrollView contentContainerStyle={s.wrap} keyboardShouldPersistTaps="handled">
      <View style={s.hero}>
        <View style={{ flexDirection: 'row' }}>
          <PlayingCard c="KS" style={{ transform: [{ rotate: '-12deg' }] }} />
          <PlayingCard c="AH" zero style={{ transform: [{ rotate: '2deg' }], marginLeft: -22 }} />
          <PlayingCard c="5D" style={{ transform: [{ rotate: '14deg' }], marginLeft: -22 }} />
        </View>
        <Text style={s.title}>Least Count</Text>
        <Text style={s.sub}>Private card rooms for 2–6 friends.{'\n'}New players start with 500 coins.</Text>
      </View>
      <View style={s.form}>
        {mode === 'up' && <Field placeholder="Player name" value={username} onChangeText={setUsername} autoCapitalize="none" />}
        <Field placeholder="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
        <Field placeholder="Password" value={password} onChangeText={setPassword} secureTextEntry />
        <Btn kind="gold" label={busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create account'} onPress={submit} disabled={busy} />
        <Btn kind="ghost" label={mode === 'in' ? 'New here? Create an account' : 'Have an account? Sign in'} onPress={() => setMode(mode === 'in' ? 'up' : 'in')} />
        {msg ? <Text style={s.err}>{msg}</Text> : null}
      </View>
    </ScrollView>
  )
}

const s = StyleSheet.create({
  wrap: { flexGrow: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 48, padding: 24 },
  hero: { alignItems: 'center', gap: 12 },
  title: { color: C.gold, fontSize: 38, fontWeight: '900' },
  sub: { color: C.sub, textAlign: 'center', lineHeight: 20 },
  form: { width: 320, gap: 10 },
  err: { color: C.danger, textAlign: 'center' },
})
