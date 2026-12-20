import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { supabase } from '../lib/supabase'
import { FELTS, useAppColors, usePrefs } from '../lib/themes'
import type { Settings } from '../lib/types'
import { Btn, Field, Stepper } from '../components/ui'
import SideMenu from '../components/SideMenu'

export default function LobbyScreen({ me, enter }: { me: string; enter: (id: string) => void }) {
  const colors = useAppColors()
  const { prefs } = usePrefs()
  const { width } = useWindowDimensions()
  const [menu, setMenu] = useState(false)
  const [create, setCreate] = useState(false)
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [name, setName] = useState(''); const [coins, setCoins] = useState(0)
  const [g, setG] = useState({ score: 200, full: 80, open: 20, mid: 40, tie: 1, showLimit: 10, turnSeconds: 60, bet: 0, theme: prefs.felt })
  const s = useMemo(() => StyleSheet.create({
    root: { flex: 1, padding: 12, backgroundColor: colors.bg },
    top: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
    heading: { minWidth: 0, gap: 2 },
    eyebrow: { color: colors.gold, fontSize: 8, fontWeight: '900', letterSpacing: 1.1 },
    burger: { width: 48, height: 48, borderRadius: 14, backgroundColor: colors.panelSolid, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
    burgerText: { color: colors.text, fontSize: 22 },
    hello: { color: colors.text, fontSize: 18, fontWeight: '900', flexShrink: 1 },
    coinPill: { backgroundColor: colors.accentSoft, borderColor: colors.accentLine, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 9 },
    coinText: { color: colors.gold, fontWeight: '900', fontSize: 15 },
    home: { flex: 1, flexDirection: 'row', gap: 14, alignItems: 'stretch' },
    homeCompact: { flexDirection: 'column', justifyContent: 'center' },
    card: { flex: 1, minWidth: 0, backgroundColor: colors.panelSolid, borderRadius: 20, padding: 18, gap: 10, borderWidth: 1, borderColor: colors.line, justifyContent: 'center' },
    hostCard: { borderColor: colors.accentLine, backgroundColor: colors.panelRaised },
    joinCard: { backgroundColor: colors.panelSolid },
    cardStep: { color: colors.gold, fontSize: 9, fontWeight: '900', letterSpacing: 1.3 },
    cardTitle: { color: colors.text, fontWeight: '900', fontSize: 17 },
    sub: { color: colors.sub, lineHeight: 19, fontSize: 13 },
    err: { color: colors.danger },
    feedback: { alignItems: 'center', gap: 4 },
    form: { flexDirection: 'row', gap: 14, alignItems: 'flex-start', paddingBottom: 20 },
    formCompact: { flexDirection: 'column' },
    col: { flex: 1, minWidth: 0, backgroundColor: colors.panelSolid, borderRadius: 18, padding: 16, gap: 8, borderWidth: 1, borderColor: colors.line },
    themes: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    theme: { padding: 6, borderRadius: 12, borderWidth: 2, borderColor: 'transparent', alignItems: 'center' },
    themeOn: { borderColor: colors.gold, backgroundColor: colors.accentSoft },
    themeName: { color: colors.sub, fontSize: 10, marginTop: 3 },
  }), [colors])

  const loadLobby = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try {
      const { data, error } = await supabase.rpc('lobby_snapshot')
      if (error) {
        setLoadError(error.message)
        return
      }
      const snapshot = data as { profile: { username: string; coins: number }; leaderboard: unknown[] }
      setName(snapshot.profile.username)
      setCoins(snapshot.profile.coins)
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Unable to load your profile. Try again.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadLobby()
  }, [loadLobby, me])

  const go = async (fn: string, args: object) => {
    if (busy) return
    setErr('')
    setBusy(true)
    try {
      const { data, error } = await supabase.rpc(fn, args)
      if (error) setErr(error.message)
      else enter(data as string)
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'That action could not be completed. Try again.')
    } finally {
      setBusy(false)
    }
  }
  const settings: Settings = { p_game_score: g.score, p_full_count: g.full, p_open_drop: g.open, p_middle_drop: g.mid, p_tie_value: g.tie, p_show_limit: g.showLimit, p_turn_seconds: g.turnSeconds, p_bet: g.bet, p_theme: g.theme }
  const set = (k: keyof typeof g) => (n: number) => setG(o => ({ ...o, [k]: n }))

  return (
    <View style={s.root}>
      <View style={s.top}>
        <Pressable
          onPress={() => setMenu(true)}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Open profile and settings"
          style={s.burger}
        >
          <Text style={s.burgerText} accessibilityElementsHidden>☰</Text>
        </Pressable>
        <View style={s.heading}>
          <Text style={s.eyebrow}>LEAST COUNT · PRIVATE TABLES</Text>
          <Text numberOfLines={1} style={s.hello}>{create ? 'Set up your table' : loading ? 'Welcome back' : `Welcome, ${name}`}</Text>
        </View>
        <View style={{ flex: 1 }} />
        {create && (
          <>
            <Btn kind="ghost" label="Back" onPress={() => setCreate(false)} />
            <Btn kind="gold" label={busy ? 'Creating…' : 'Create room'} disabled={busy} onPress={() => go('create_room', settings)} />
          </>
        )}
        <View style={s.coinPill} accessible accessibilityLabel={`${coins} coins`}>
          <Text style={s.coinText}>🪙 {loading ? '…' : coins}</Text>
        </View>
      </View>

      {loadError ? (
        <View style={s.feedback}>
          <Text style={s.err} accessibilityRole="alert" accessibilityLiveRegion="polite">{loadError}</Text>
          <Btn kind="ghost" label="Retry loading" disabled={loading} onPress={() => void loadLobby()} />
        </View>
      ) : null}

      {!create ? (
        <View style={[s.home, width < 680 && s.homeCompact]}>
          <View style={[s.card, s.hostCard]}>
            <Text style={s.cardStep}>01 · HOST</Text>
            <Text style={s.cardTitle}>Host a game</Text>
            <Text style={s.sub}>Set the scoring and table feel, then deal when everyone is ready.</Text>
            <Btn kind="gold" label="Set up a table" disabled={busy} onPress={() => setCreate(true)} />
          </View>
          <View style={[s.card, s.joinCard]}>
            <Text style={s.cardStep}>02 · JOIN</Text>
            <Text style={s.cardTitle}>Join a friend</Text>
            <Text style={s.sub}>Enter the five-character code your host shared.</Text>
            <Field accessibilityLabel="Five-character room code" placeholder="ROOM CODE" maxLength={5} autoCapitalize="characters" autoCorrect={false} value={code} onChangeText={t => setCode(t.toUpperCase())} />
            <Btn kind="plain" label={busy ? 'Joining…' : 'Join room'} disabled={busy || code.trim().length !== 5} onPress={() => go('join_room', { p_code: code })} />
          </View>
          {err ? <Text style={s.err} accessibilityRole="alert" accessibilityLiveRegion="polite">{err}</Text> : null}
        </View>
      ) : (
        <ScrollView contentContainerStyle={[s.form, width < 680 && s.formCompact]}>
          <View style={s.col}>
            <Text style={s.cardStep}>TABLE RULES</Text>
            <Text style={s.cardTitle}>Scoring</Text>
            <Stepper label="Game total score" hint="Reach it and you're out" value={g.score} min={50} max={1000} step={50} onChange={n => setG(o => ({ ...o, score: n, full: Math.min(o.full, n), open: Math.min(o.open, n), mid: Math.min(o.mid, n) }))} />
            <Stepper label="Full count" hint="Wrong show penalty" value={g.full} min={0} max={g.score} step={10} onChange={set('full')} />
            <Stepper label="Open drop" hint="Drop before your first turn" value={g.open} min={0} max={g.score} step={5} onChange={set('open')} />
            <Stepper label="Middle drop" hint="Drop after you've played" value={g.mid} min={0} max={g.score} step={5} onChange={set('mid')} />
            <Stepper label="Tie value" hint="Given to each tied player on a show" value={g.tie} min={0} max={20} step={1} onChange={set('tie')} />
            <Stepper label="Show value" hint="Maximum hand points to call SHOW" value={g.showLimit} min={7} max={10} step={1} onChange={set('showLimit')} />
            <Stepper label="Turn timer" hint="On timeout, draw one card and pass" value={g.turnSeconds} min={10} max={60} step={5} onChange={set('turnSeconds')} />
          </View>
          <View style={s.col}>
            <Text style={s.cardStep}>OPTIONAL</Text>
            <Text style={s.cardTitle}>Bet</Text>
            <Stepper label="Bet per player" hint={`Winner takes the pot · you have ${coins}`} value={g.bet} min={0} max={Math.max(0, coins)} step={25} onChange={set('bet')} />
            <Text style={s.cardTitle}>Table theme</Text>
            <View style={s.themes}>
              {FELTS.map(f => (
                <Pressable
                  key={f.id}
                  onPress={() => setG(o => ({ ...o, theme: f.id }))}
                  accessibilityRole="button"
                  accessibilityLabel={`Table theme: ${f.name}`}
                  accessibilityState={{ selected: g.theme === f.id }}
                  style={[s.theme, g.theme === f.id && s.themeOn]}
                >
                  <View style={{ width: 56, height: 36, borderRadius: 8, backgroundColor: f.top, borderWidth: 4, borderColor: f.rail }} />
                  <Text style={s.themeName}>{f.name}</Text>
                </Pressable>
              ))}
            </View>
            {err ? <Text style={s.err}>{err}</Text> : null}
          </View>
        </ScrollView>
      )}
      <SideMenu me={me} visible={menu} onClose={() => setMenu(false)} />
    </View>
  )
}
