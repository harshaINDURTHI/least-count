import React, { useEffect, useRef } from 'react'
import { Animated, ScrollView, StyleSheet, Text, View } from 'react-native'
import { rank } from '../lib/cards'
import { C } from '../lib/themes'
import type { Player, Room } from '../lib/types'
import PlayingCard from './PlayingCard'
import { Btn } from './ui'

type Props = {
  room: Room; players: Player[]; scores: Record<string, number>; me: string
  onNext: () => void; busy: boolean
}

function Reveal({ i, children }: { i: number; children: React.ReactNode }) {
  const v = useRef(new Animated.Value(0)).current
  useEffect(() => { Animated.timing(v, { toValue: 1, duration: 380, delay: 140 * i, useNativeDriver: true }).start() }, [v, i])
  return <Animated.View style={{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }}>{children}</Animated.View>
}

export default function ResultSheet({ room, players, scores, me, onNext, busy }: Props) {
  const r = room.result
  if (!r) return null
  const name = (id: string) => players.find(p => p.user_id === id)?.name ?? '?'
  const names = (ids: string[]) => ids.map(name).join(' & ')
  const over = !!r.game_over
  const iAmHost = room.host === me

  let title = ''; let sub = ''; let tone = C.gold
  if (over) {
    const w = r.game_winners ?? []
    title = `🏆 ${names(w)} ${w.length > 1 ? 'win' : 'wins'} the game`
    if ((r.pot ?? 0) > 0) {
      const net = w.includes(me) ? (r.share ?? 0) - room.bet : -room.bet
      sub = `Pot ${r.pot} coins · ${w.includes(me) ? `you won ${net >= 0 ? '+' : ''}${net}` : `you lost ${room.bet}`} coins`
      tone = net >= 0 ? C.good : C.danger
    }
  } else if (r.winners.length) {
    title = `${names(r.winners)} won the round`
    sub = r.caller ? `${name(r.caller)} called show` : 'Everyone else dropped'
  } else {
    title = `It's a tie`
    sub = `${names(r.tied)} get ${room.tie_value} point${room.tie_value === 1 ? '' : 's'} each`
  }

  return (
    <View style={s.backdrop}>
      <View style={s.sheet}>
        <View style={s.left}>
          <Text style={s.round}>ROUND {room.round}</Text>
          <Text style={[s.title, over && { color: C.gold }]}>{title}</Text>
          {sub ? <Text style={[s.sub, over && { color: tone }]}>{sub}</Text> : null}
          <View style={{ flex: 1 }} />
          {iAmHost
            ? <Btn kind="gold" disabled={busy} label={over ? 'Start a new game' : 'Deal next round'} onPress={onNext} />
            : <Text style={s.wait}>Waiting for the host to {over ? 'start a new game' : 'deal'}…</Text>}
          {over && iAmHost && room.bet > 0 && <Text style={s.hint}>A new game stakes {room.bet} coins from each player.</Text>}
        </View>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 8, paddingRight: 4 }}>
          {players.filter(p => p.in_round || r.hands[p.user_id]).map((p, i) => {
            const cards = r.hands[p.user_id] ?? []
            const added = r.added[p.user_id] ?? 0
            const won = r.winners.includes(p.user_id), tied = r.tied.includes(p.user_id)
            const dropped = r.dropped.includes(p.user_id)
            const newlyOut = (r.eliminated ?? []).includes(p.user_id)
            const total = scores[p.user_id] ?? 0
            const pct = Math.min(1, total / Math.max(1, room.game_score))
            return (
              <Reveal key={p.user_id} i={i}>
                <View style={[s.row, won && s.rowWin, tied && s.rowTie, p.user_id === me && s.rowMe]}>
                  <View style={{ width: 98 }}>
                    <Text style={s.pname} numberOfLines={1}>{p.name}{p.user_id === me ? ' (you)' : ''}</Text>
                    <View style={s.tags}>
                      {won && <Tag t="WINNER" c={C.good} />}{tied && <Tag t="TIE" c={C.gold} />}
                      {r.caller === p.user_id && <Tag t="SHOW" c="#93c5fd" />}
                      {dropped && <Tag t="DROPPED" c={C.sub} />}{newlyOut && <Tag t="OUT" c={C.danger} />}
                    </View>
                  </View>
                  <View style={s.cards}>
                    {dropped ? <Text style={s.sub}>left the round</Text>
                      : cards.map((c, k) => <PlayingCard key={k} c={c} scale={0.45} zero={rank(c) === room.joker} style={{ marginLeft: k ? -14 : 0 }} />)}
                  </View>
                  <View style={{ width: 54, alignItems: 'center' }}>
                    {!dropped && <Text style={s.hand}>{r.totals[p.user_id]} pts</Text>}
                    <Text style={[s.added, { color: added === 0 ? C.good : added <= room.tie_value ? C.gold : C.danger }]}>{added === 0 ? '0' : `+${added}`}</Text>
                  </View>
                  <View style={{ width: 92 }}>
                    <Text style={s.total}>{total} <Text style={s.of}>/ {room.game_score}</Text></Text>
                    <View style={s.bar}><View style={[s.fill, { width: `${pct * 100}%`, backgroundColor: pct > 0.8 ? C.danger : pct > 0.55 ? C.gold : C.good }]} /></View>
                  </View>
                </View>
              </Reveal>
            )
          })}
        </ScrollView>
      </View>
    </View>
  )
}

const Tag = ({ t, c }: { t: string; c: string }) => <Text style={[s.tag, { color: c, borderColor: c }]}>{t}</Text>

const s = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.72)', zIndex: 200, padding: 14, justifyContent: 'center' },
  sheet: { flexDirection: 'row', gap: 16, backgroundColor: '#0f261c', borderRadius: 20, borderWidth: 1, borderColor: C.line, padding: 16, maxHeight: '100%' },
  left: { width: 190 },
  round: { color: C.sub, letterSpacing: 2, fontSize: 11, fontWeight: '800' },
  title: { color: C.text, fontSize: 22, fontWeight: '900', marginTop: 4, lineHeight: 27 },
  sub: { color: C.sub, marginTop: 6, fontSize: 12 },
  wait: { color: C.sub, textAlign: 'center' },
  hint: { color: C.sub, fontSize: 11, textAlign: 'center', marginTop: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 14, padding: 8, borderWidth: 1, borderColor: 'transparent' },
  rowWin: { borderColor: C.good, backgroundColor: 'rgba(74,222,128,0.1)' },
  rowTie: { borderColor: C.gold, backgroundColor: 'rgba(245,196,81,0.1)' },
  rowMe: { borderStyle: 'dashed' },
  pname: { color: C.text, fontWeight: '800', fontSize: 13 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 3, marginTop: 3 },
  tag: { fontSize: 8, fontWeight: '900', borderWidth: 1, borderRadius: 4, paddingHorizontal: 3, paddingVertical: 1 },
  cards: { flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  hand: { color: C.sub, fontSize: 11 },
  added: { fontSize: 20, fontWeight: '900' },
  total: { color: C.text, fontWeight: '900', fontSize: 15 },
  of: { color: C.sub, fontSize: 11, fontWeight: '600' },
  bar: { height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.12)', marginTop: 4, overflow: 'hidden' },
  fill: { height: 5, borderRadius: 3 },
})
