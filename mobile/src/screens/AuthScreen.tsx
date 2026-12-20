import React, { useMemo, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { supabase } from '../lib/supabase'
import { useAppColors } from '../lib/themes'
import { Btn, Field } from '../components/ui'
import PlayingCard from '../components/PlayingCard'

export default function AuthScreen() {
  const colors = useAppColors()
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [username, setUsername] = useState('')
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false)
  const s = useMemo(() => StyleSheet.create({
    wrap: { flexGrow: 1, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 22, padding: 22 },
    hero: { alignItems: 'center', gap: 8 },
    eyebrow: { color: colors.gold, fontSize: 10, fontWeight: '900', letterSpacing: 1.8, marginTop: 6 },
    title: { color: colors.text, fontSize: 34, fontWeight: '900', letterSpacing: -1 },
    sub: { color: colors.sub, textAlign: 'center', lineHeight: 21, fontSize: 14 },
    form: { width: '100%', maxWidth: 420, gap: 13, padding: 20, borderRadius: 20, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panelSolid },
    formTitle: { color: colors.text, fontSize: 22, fontWeight: '900', marginBottom: 2 },
    fieldGroup: { gap: 7 },
    label: { color: colors.text, fontSize: 13, fontWeight: '700' },
    err: { color: colors.danger, textAlign: 'center', lineHeight: 20 },
  }), [colors])

  const submit = async () => {
    if (busy) return
    setMsg(''); setBusy(true)
    try {
      const r = mode === 'in'
        ? await supabase.auth.signInWithPassword({ email: email.trim(), password })
        : await supabase.auth.signUp({ email: email.trim(), password, options: { data: { username: username.trim() } } })
      if (r.error) setMsg(r.error.message)
      else if (mode === 'up' && !r.data.session) setMsg('Check your email to confirm your account, then sign in.')
    } catch (error) {
      setMsg(error instanceof Error ? error.message : 'Unable to reach the sign-in service. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <ScrollView contentContainerStyle={s.wrap} keyboardShouldPersistTaps="handled">
      <View style={s.hero}>
        <View style={{ flexDirection: 'row' }}>
          <PlayingCard c="KS" style={{ transform: [{ rotate: '-12deg' }] }} />
          <PlayingCard c="AH" zero style={{ transform: [{ rotate: '2deg' }], marginLeft: -22 }} />
          <PlayingCard c="5D" style={{ transform: [{ rotate: '14deg' }], marginLeft: -22 }} />
        </View>
        <Text style={s.eyebrow}>PRIVATE TABLES · 2–6 PLAYERS</Text>
        <Text style={s.title}>Least Count</Text>
        <Text style={s.sub}>A good game is better together.{'\n'}New players start with 500 coins.</Text>
      </View>
      <View style={s.form}>
        <Text style={s.formTitle}>{mode === 'in' ? 'Welcome back' : 'Join the table'}</Text>
        {mode === 'up' && (
          <View style={s.fieldGroup}>
            <Text style={s.label}>Player name</Text>
            <Field accessibilityLabel="Player name" placeholder="How should friends see you?" value={username} onChangeText={setUsername} autoCapitalize="words" autoComplete="nickname" />
          </View>
        )}
        <View style={s.fieldGroup}>
          <Text style={s.label}>Email</Text>
          <Field accessibilityLabel="Email" placeholder="you@example.com" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
        </View>
        <View style={s.fieldGroup}>
          <Text style={s.label}>Password</Text>
          <Field accessibilityLabel="Password" placeholder="Enter your password" value={password} onChangeText={setPassword} secureTextEntry autoComplete={mode === 'in' ? 'current-password' : 'new-password'} />
        </View>
        <Btn kind="gold" label={busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create account'} onPress={submit} disabled={busy} />
        <Btn kind="ghost" label={mode === 'in' ? 'New here? Create an account' : 'Already playing? Sign in'} onPress={() => { setMsg(''); setMode(mode === 'in' ? 'up' : 'in') }} disabled={busy} />
        {msg ? <Text style={s.err} accessibilityRole="alert" accessibilityLiveRegion="polite">{msg}</Text> : null}
      </View>
    </ScrollView>
  )
}
