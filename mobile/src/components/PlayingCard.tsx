import React from 'react'
import { StyleSheet, Text, View, ViewStyle } from 'react-native'
import { rank, suit, SUIT } from '../lib/cards'
import { backOf, faceOf, usePrefs } from '../lib/themes'

export const CARD_W = 62
export const CARD_H = 88

type Props = { c?: string; back?: boolean; scale?: number; zero?: boolean; selected?: boolean; dim?: boolean; style?: ViewStyle }

export default function PlayingCard({ c, back, scale = 1, zero, selected, dim, style }: Props) {
  const { prefs } = usePrefs()
  const w = CARD_W * scale, h = CARD_H * scale
  const base: ViewStyle = { width: w, height: h, borderRadius: 7 * scale, opacity: dim ? 0.55 : 1 }

  if (back || !c) {
    const b = backOf(prefs.back)
    return (
      <View style={[base, s.back, { backgroundColor: b.bg, borderColor: b.line }, style]}>
        <View style={[s.backInner, { borderColor: b.line, borderRadius: 4 * scale }]}>
          <Text style={{ color: b.line, fontSize: 26 * scale, opacity: 0.9 }}>{b.glyph}</Text>
        </View>
      </View>
    )
  }
  const f = faceOf(prefs.face)
  const red = suit(c) === 'H' || suit(c) === 'D'
  const ink = red ? f.red : f.black
  const sym = SUIT[suit(c)]
  return (
    <View style={[base, s.face, { backgroundColor: f.bg, borderColor: selected ? '#f5c451' : f.border }, selected && s.selected, style]}>
      <View style={[s.corner, { left: 4 * scale, top: 3 * scale }]}>
        <Text style={{ color: ink, fontWeight: '800', fontSize: 15 * scale, lineHeight: 16 * scale }}>{rank(c)}</Text>
        <Text style={{ color: ink, fontSize: 13 * scale, lineHeight: 14 * scale }}>{sym}</Text>
      </View>
      <Text style={{ color: ink, fontSize: 32 * scale }}>{sym}</Text>
      {zero && (
        <View style={[s.zero, { width: 18 * scale, height: 18 * scale, borderRadius: 9 * scale }]}>
          <Text style={{ color: '#fff', fontSize: 11 * scale, fontWeight: '800' }}>0</Text>
        </View>
      )}
    </View>
  )
}

const s = StyleSheet.create({
  back: { borderWidth: 2, alignItems: 'center', justifyContent: 'center', padding: 4 },
  backInner: { flex: 1, alignSelf: 'stretch', borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  face: { borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  selected: { shadowColor: '#f5c451', shadowOpacity: 0.9, shadowRadius: 8, elevation: 8 },
  corner: { position: 'absolute', alignItems: 'center' },
  zero: { position: 'absolute', right: 3, bottom: 3, backgroundColor: '#16a34a', alignItems: 'center', justifyContent: 'center' },
})
