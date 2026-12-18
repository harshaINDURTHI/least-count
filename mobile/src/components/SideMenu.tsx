import React, { useEffect, useRef, useState } from 'react'
import { Animated, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { supabase } from '../lib/supabase'
import { BACKS, C, FACES, FELTS, usePrefs } from '../lib/themes'
import type { LedgerRow, Profile } from '../lib/types'
import PlayingCard from './PlayingCard'
import { Btn } from './ui'

type Board = { username: string; coins: number; game_wins: number }
type Props = {
  me: string; visible: boolean; onClose: () => void
  table?: { canDrop: boolean; dropPenalty: number; onDrop: () => void; onLeave: () => void }
}

export default function SideMenu({ me, visible, onClose, table }: Props) {
  const { prefs, setPrefs } = usePrefs()
  const [prof, setProf] = useState<Profile | null>(null)
  const [ledger, setLedger] = useState<LedgerRow[]>([])
  const [board, setBoard] = useState<Board[]>([])
  const x = useRef(new Animated.Value(-380)).current

  useEffect(() => {
    if (!visible) return
    x.setValue(-380)
    Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start()
    supabase.from('profiles').select('username,coins,games,wins,games_played,game_wins').eq('id', me).single().then(r => setProf(r.data as Profile))
    supabase.from('coin_ledger').select('id,delta,reason,room_code,created_at').order('id', { ascending: false }).limit(40).then(r => setLedger((r.data ?? []) as LedgerRow[]))
    supabase.from('profiles').select('username,coins,game_wins').order('coins', { ascending: false }).limit(8).then(r => setBoard((r.data ?? []) as Board[]))
  }, [visible, me, x])

  const net = ledger.reduce((a, l) => a + l.delta, 0)
  const rate = prof && prof.games > 0 ? Math.round((prof.wins / prof.games) * 100) : 0
  const initial = (prof?.username ?? '?').slice(0, 1).toUpperCase()

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} supportedOrientations={['landscape', 'landscape-left', 'landscape-right']}>
      <View style={s.wrap}>
        <Animated.View style={[s.panel, { transform: [{ translateX: x }] }]}>
          <ScrollView contentContainerStyle={{ padding: 18, gap: 16 }}>
            <View style={s.head}>
              <View style={s.avatar}><Text style={s.avatarText}>{initial}</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={s.name}>{prof?.username ?? '…'}</Text>
                <Text style={s.coins}>🪙 {prof?.coins ?? '…'} coins</Text>
              </View>
              <Pressable onPress={onClose} hitSlop={12}><Text style={s.close}>✕</Text></Pressable>
            </View>

            <Text style={s.h}>Statistics</Text>
            <View style={s.grid}>
              <Tile label="Game wins" value={prof?.game_wins ?? 0} />
              <Tile label="Games played" value={prof?.games_played ?? 0} />
              <Tile label="Round wins" value={prof?.wins ?? 0} />
              <Tile label="Round win rate" value={`${rate}%`} />
              <Tile label="Net coins (recent)" value={`${net >= 0 ? '+' : ''}${net}`} tone={net >= 0 ? C.good : C.danger} />
              <Tile label="Rounds played" value={prof?.games ?? 0} />
            </View>

            <Text style={s.h}>Coin history</Text>
            {ledger.length === 0 && <Text style={s.sub}>No bets yet. Create a room with a bet to get started.</Text>}
            {ledger.slice(0, 8).map(l => (
              <View key={l.id} style={s.row}>
                <Text style={s.rowMain}>{l.reason === 'win' ? 'Won pot' : 'Bet staked'} · {l.room_code ?? '—'}</Text>
                <Text style={{ color: l.delta >= 0 ? C.good : C.danger, fontWeight: '800' }}>{l.delta >= 0 ? '+' : ''}{l.delta}</Text>
              </View>
            ))}

            <Text style={s.h}>Cards</Text>
            <Text style={s.sub}>Card back</Text>
            <View style={s.pickRow}>
              {BACKS.map(b => (
                <Pressable key={b.id} onPress={() => setPrefs({ back: b.id })} style={[s.pick, prefs.back === b.id && s.picked]}>
                  <View style={{ width: 34, height: 48, borderRadius: 5, backgroundColor: b.bg, borderWidth: 2, borderColor: b.line, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: b.line }}>{b.glyph}</Text>
                  </View>
                </Pressable>
              ))}
            </View>
            <Text style={s.sub}>Card face</Text>
            <View style={s.pickRow}>
              {FACES.map(f => (
                <Pressable key={f.id} onPress={() => setPrefs({ face: f.id })} style={[s.pick, prefs.face === f.id && s.picked, { alignItems: 'center' }]}>
                  <View style={{ width: 34, height: 48, borderRadius: 5, backgroundColor: f.bg, borderWidth: 1.5, borderColor: f.border, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: f.red, fontSize: 18 }}>♥</Text>
                  </View>
                  <Text style={s.pickName}>{f.name}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={s.sub}>Preview</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <PlayingCard c="QH" scale={0.7} /><PlayingCard c="7S" scale={0.7} zero /><PlayingCard back scale={0.7} />
            </View>
            <Text style={s.sub}>Default table for rooms you create</Text>
            <View style={s.pickRow}>
              {FELTS.map(f => (
                <Pressable key={f.id} onPress={() => setPrefs({ felt: f.id })} style={[s.pick, prefs.felt === f.id && s.picked, { alignItems: 'center' }]}>
                  <View style={{ width: 44, height: 30, borderRadius: 6, backgroundColor: f.top, borderWidth: 3, borderColor: f.rail }} />
                  <Text style={s.pickName}>{f.name.split(' ')[0]}</Text>
                </Pressable>
              ))}
            </View>

            <Text style={s.h}>Top players by coins</Text>
            {board.map((b, i) => (
              <View key={b.username} style={s.row}>
                <Text style={s.rowMain}>{i + 1}. {b.username}</Text>
                <Text style={{ color: C.gold, fontWeight: '800' }}>🪙 {b.coins}</Text>
              </View>
            ))}

            {table && (
              <>
                <Text style={s.h}>This table</Text>
                <Btn kind="danger" disabled={!table.canDrop} label={`Drop this round (−${table.dropPenalty} pts)`} onPress={() => { onClose(); table.onDrop() }} />
                {!table.canDrop && <Text style={s.sub}>You can drop on your own turn only.</Text>}
                <Btn kind="ghost" label="Leave room" onPress={() => { onClose(); table.onLeave() }} />
              </>
            )}
            <Btn kind="ghost" label="Sign out" onPress={() => supabase.auth.signOut()} />
          </ScrollView>
        </Animated.View>
        <Pressable style={{ flex: 1 }} onPress={onClose} />
      </View>
    </Modal>
  )
}

const Tile = ({ label, value, tone }: { label: string; value: string | number; tone?: string }) => (
  <View style={s.tile}><Text style={[s.tileValue, tone ? { color: tone } : null]}>{value}</Text><Text style={s.tileLabel}>{label}</Text></View>
)

const s = StyleSheet.create({
  wrap: { flex: 1, flexDirection: 'row', backgroundColor: 'rgba(0,0,0,0.55)' },
  panel: { width: 340, backgroundColor: C.panelSolid, borderRightWidth: 1, borderColor: C.line },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 24, fontWeight: '900', color: '#2b1d00' },
  name: { color: C.text, fontSize: 18, fontWeight: '800' },
  coins: { color: C.gold, fontWeight: '700', marginTop: 2 },
  close: { color: C.sub, fontSize: 20 },
  h: { color: C.gold, fontWeight: '800', fontSize: 12, letterSpacing: 1.2, textTransform: 'uppercase', marginTop: 4 },
  sub: { color: C.sub, fontSize: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { width: '31%', flexGrow: 1, backgroundColor: 'rgba(255,255,255,0.07)', borderRadius: 12, padding: 10 },
  tileValue: { color: C.text, fontSize: 20, fontWeight: '900' },
  tileLabel: { color: C.sub, fontSize: 10, marginTop: 2 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  rowMain: { color: C.text, fontSize: 13 },
  pickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pick: { padding: 5, borderRadius: 10, borderWidth: 2, borderColor: 'transparent' },
  picked: { borderColor: C.gold, backgroundColor: 'rgba(245,196,81,0.12)' },
  pickName: { color: C.sub, fontSize: 10, marginTop: 3 },
})
