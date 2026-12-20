import React from 'react'
import { StyleSheet, Text, View, ViewStyle } from 'react-native'
import { rank, suit, SUIT } from '../lib/cards'
import { backOf, faceOf, useAppColors, usePrefs } from '../lib/themes'

export const CARD_W = 62
export const CARD_H = 88

type Props = {
  c?: string; back?: boolean; scale?: number; zero?: boolean; jokerLabel?: boolean
  selected?: boolean; dim?: boolean; style?: ViewStyle
}

export default function PlayingCard({ c, back, scale = 1, zero, jokerLabel = false, selected, dim, style }: Props) {
  const { prefs } = usePrefs()
  const colors = useAppColors()
  const w = CARD_W * scale, h = CARD_H * scale
  const base: ViewStyle = { width: w, height: h, borderRadius: 7 * scale, opacity: dim ? 0.55 : 1 }

  if (back || !c) {
    const b = backOf(prefs.back)
    return (
      <View style={[base, s.back, { backgroundColor: b.bg, borderColor: b.line, padding: 4 * scale }, style]}>
        <View style={[s.backInner, { borderColor: b.line, borderRadius: 4 * scale, paddingVertical: 5 * scale }]}>
          {scale < 0.4 ? (
            <Text style={{ color: b.line, fontSize: 18 * scale }}>{b.glyph}</Text>
          ) : (
            <>
              <Text style={[s.backPattern, { color: b.line, fontSize: 12 * scale }]}>{b.glyph}  ✦  {b.glyph}</Text>
              <View style={[s.backEmblem, { width: 26 * scale, height: 26 * scale, borderColor: b.line, transform: [{ rotate: '45deg' }] }]}>
                <Text style={{ color: b.line, fontSize: 18 * scale, opacity: 0.95, transform: [{ rotate: '-45deg' }] }}>{b.glyph}</Text>
              </View>
              <Text style={[s.backPattern, { color: b.line, fontSize: 12 * scale }]}>{b.glyph}  ✦  {b.glyph}</Text>
            </>
          )}
        </View>
      </View>
    )
  }
  const f = faceOf(prefs.face)
  const red = suit(c) === 'H' || suit(c) === 'D'
  const ink = red ? f.red : f.black
  const sym = SUIT[suit(c)]
  return (
    <View style={[base, s.face, { backgroundColor: f.bg, borderColor: selected ? colors.gold : f.border }, selected && { shadowColor: colors.gold }, style]}>
      <View pointerEvents="none" style={[s.faceInset, { borderColor: f.border, borderRadius: 4 * scale }]} />
      <View style={[s.corner, { left: 4 * scale, top: 3 * scale }]}>
        <Text style={{ color: ink, fontWeight: '800', fontSize: 15 * scale, lineHeight: 16 * scale }}>{rank(c)}</Text>
        <Text style={{ color: ink, fontSize: 13 * scale, lineHeight: 14 * scale }}>{sym}</Text>
      </View>
      <Text style={{ color: ink, fontSize: 32 * scale, fontWeight: '700' }}>{sym}</Text>
      {!jokerLabel && (
        <View style={[s.corner, s.cornerBottom, { right: 4 * scale, bottom: 3 * scale, transform: [{ rotate: '180deg' }] }]}>
          <Text style={{ color: ink, fontWeight: '800', fontSize: 15 * scale, lineHeight: 16 * scale }}>{rank(c)}</Text>
          <Text style={{ color: ink, fontSize: 13 * scale, lineHeight: 14 * scale }}>{sym}</Text>
        </View>
      )}
      {jokerLabel ? (
        <View style={[s.jokerRibbon, { height: 14 * scale, backgroundColor: colors.gold }]}>
          <Text style={{ color: colors.accentInk, fontSize: 8 * scale, fontWeight: '900', letterSpacing: 0.6 * scale }}>JOKER</Text>
        </View>
      ) : zero ? (
        <View style={[s.zero, { width: 18 * scale, height: 18 * scale, borderRadius: 9 * scale }]}>
          <Text style={{ color: '#fff', fontSize: 11 * scale, fontWeight: '800' }}>0</Text>
        </View>
      ) : null}
    </View>
  )
}

const s = StyleSheet.create({
  back: { borderWidth: 2, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 3, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  backInner: { flex: 1, alignSelf: 'stretch', borderWidth: 1, alignItems: 'center', justifyContent: 'space-between', overflow: 'hidden' },
  backPattern: { fontWeight: '700', letterSpacing: 1 },
  backEmblem: { borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  face: { borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', shadowColor: '#172016', shadowOpacity: 0.24, shadowRadius: 5, shadowOffset: { width: 0, height: 3 }, elevation: 4 },
  faceInset: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, margin: 3, borderWidth: 0.7 },
  corner: { position: 'absolute', alignItems: 'center' },
  cornerBottom: { top: 'auto', left: 'auto' },
  jokerRibbon: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#e8c15d', alignItems: 'center', justifyContent: 'center' },
  zero: { position: 'absolute', right: 3, bottom: 3, backgroundColor: '#16a34a', alignItems: 'center', justifyContent: 'center' },
})
