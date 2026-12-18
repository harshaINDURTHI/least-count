import React, { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { supabase } from '../lib/supabase'
import { C, FELTS, usePrefs } from '../lib/themes'
import type { Settings } from '../lib/types'
import { Btn, Field, Stepper } from '../components/ui'
import SideMenu from '../components/SideMenu'

export default function LobbyScreen({ me, enter }: { me: string; enter: (id: string) => void }) {
  const { prefs } = usePrefs()
  const [menu, setMenu] = useState(false)
  const [create, setCreate] = useState(false)
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')
  const [name, setName] = useState(''); const [coins, setCoins] = useState(0)
  const [g, setG] = useState({ score: 200, full: 80, open: 20, mid: 40, tie: 1, bet: 0, theme: prefs.felt })

  useEffect(() => {
    supabase.from('profiles').select('username,coins').eq('id', me).single().then(r => {
      if (r.data) { setName(r.data.username); setCoins(r.data.coins) }
    })
  }, [me, menu, create])

  const go = async (fn: string, args: object) => {
    setErr('')
    const { data, error } = await supabase.rpc(fn, args)
    if (error) setErr(error.message); else enter(data as string)
  }
  const settings: Settings = { p_game_score: g.score, p_full_count: g.full, p_open_drop: g.open, p_middle_drop: g.mid, p_tie_value: g.tie, p_bet: g.bet, p_theme: g.theme }
  const set = (k: keyof typeof g) => (n: number) => setG(o => ({ ...o, [k]: n }))

  return (
    <View style={s.root}>
      <View style={s.top}>
        <Pressable onPress={() => setMenu(true)} hitSlop={10} style={s.burger}><Text style={s.burgerText}>☰</Text></Pressable>
        <Text style={s.hello}>{create ? 'Room settings' : `Welcome${name ? ', ' + name : ''}`}</Text>
        <View style={{ flex: 1 }} />
        {create && (
          <>
            <Btn kind="ghost" label="Back" onPress={() => setCreate(false)} />
            <Btn kind="gold" label="Create room" onPress={() => go('create_room', settings)} />
          </>
        )}
        <View style={s.coinPill}><Text style={s.coinText}>🪙 {coins}</Text></View>
      </View>

      {!create ? (
        <View style={s.home}>
          <View style={s.card}>
            <Text style={s.cardTitle}>Host a game</Text>
            <Text style={s.sub}>Set the game score, penalties, tie rule, bet and table theme before friends join.</Text>
            <Btn kind="gold" label="Create a room" onPress={() => setCreate(true)} />
          </View>
          <View style={s.card}>
            <Text style={s.cardTitle}>Join a friend</Text>
            <Field placeholder="Room code" maxLength={5} autoCapitalize="characters" value={code} onChangeText={t => setCode(t.toUpperCase())} />
            <Btn label="Join room" disabled={code.length < 5} onPress={() => go('join_room', { p_code: code })} />
            {err ? <Text style={s.err}>{err}</Text> : null}
          </View>
        </View>
      ) : (
        <ScrollView contentContainerStyle={s.form}>
          <View style={s.col}>
            <Text style={s.cardTitle}>Scoring</Text>
            <Stepper label="Game total score" hint="Reach it and you're out" value={g.score} min={50} max={1000} step={50} onChange={n => setG(o => ({ ...o, score: n, full: Math.min(o.full, n), open: Math.min(o.open, n), mid: Math.min(o.mid, n) }))} />
            <Stepper label="Full count" hint="Wrong show penalty" value={g.full} min={0} max={g.score} step={10} onChange={set('full')} />
            <Stepper label="Open drop" hint="Drop before your first turn" value={g.open} min={0} max={g.score} step={5} onChange={set('open')} />
            <Stepper label="Middle drop" hint="Drop after you've played" value={g.mid} min={0} max={g.score} step={5} onChange={set('mid')} />
            <Stepper label="Tie value" hint="Given to each tied player on a show" value={g.tie} min={0} max={20} step={1} onChange={set('tie')} />
          </View>
          <View style={s.col}>
            <Text style={s.cardTitle}>Bet</Text>
            <Stepper label="Bet per player" hint={`Winner takes the pot · you have ${coins}`} value={g.bet} min={0} max={Math.max(0, coins)} step={25} onChange={set('bet')} />
            <Text style={s.cardTitle}>Table theme</Text>
            <View style={s.themes}>
              {FELTS.map(f => (
                <Pressable key={f.id} onPress={() => setG(o => ({ ...o, theme: f.id }))} style={[s.theme, g.theme === f.id && s.themeOn]}>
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

const s = StyleSheet.create({
  root: { flex: 1, padding: 16 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 12 },
  burger: { width: 44, height: 44, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' },
  burgerText: { color: C.text, fontSize: 22 },
  hello: { color: C.text, fontSize: 22, fontWeight: '900' },
  coinPill: { backgroundColor: 'rgba(245,196,81,0.18)', borderColor: C.gold, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  coinText: { color: C.gold, fontWeight: '900', fontSize: 15 },
  home: { flex: 1, flexDirection: 'row', gap: 16, alignItems: 'stretch' },
  card: { flex: 1, backgroundColor: C.panel, borderRadius: 18, padding: 18, gap: 12, borderWidth: 1, borderColor: C.line, justifyContent: 'center' },
  cardTitle: { color: C.gold, fontWeight: '800', fontSize: 15 },
  sub: { color: C.sub, lineHeight: 19 },
  err: { color: C.danger },
  form: { flexDirection: 'row', gap: 16, alignItems: 'flex-start', paddingBottom: 20 },
  col: { flex: 1, backgroundColor: C.panel, borderRadius: 18, padding: 16, gap: 6, borderWidth: 1, borderColor: C.line },
  themes: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  theme: { padding: 6, borderRadius: 12, borderWidth: 2, borderColor: 'transparent', alignItems: 'center' },
  themeOn: { borderColor: C.gold, backgroundColor: 'rgba(245,196,81,0.12)' },
  themeName: { color: C.sub, fontSize: 10, marginTop: 3 },
})
