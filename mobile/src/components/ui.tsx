import React from 'react'
import { Pressable, StyleSheet, Text, TextInput, TextInputProps, View, ViewStyle } from 'react-native'
import { C } from '../lib/themes'
import { tick } from '../lib/feedback'

export function Btn({ label, onPress, kind = 'plain', disabled, style }: {
  label: string; onPress: () => void; kind?: 'gold' | 'plain' | 'danger' | 'ghost'; disabled?: boolean; style?: ViewStyle
}) {
  const bg = kind === 'gold' ? C.gold : kind === 'danger' ? '#b91c1c' : kind === 'ghost' ? 'transparent' : 'rgba(255,255,255,0.12)'
  const fg = kind === 'gold' ? '#2b1d00' : C.text
  return (
    <Pressable
      disabled={disabled}
      onPress={() => { tick(); onPress() }}
      style={({ pressed }) => [s.btn, { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 }, kind === 'ghost' && { borderWidth: 1, borderColor: C.line }, style]}>
      <Text style={[s.btnText, { color: fg }]}>{label}</Text>
    </Pressable>
  )
}

export function Field(props: TextInputProps) {
  return <TextInput placeholderTextColor="#6b8277" {...props} style={[s.input, props.style]} />
}

export function Stepper({ label, hint, value, min, max, step, onChange }: {
  label: string; hint?: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void
}) {
  const set = (n: number) => onChange(Math.max(min, Math.min(max, n)))
  return (
    <View style={s.stepper}>
      <View style={{ flex: 1 }}>
        <Text style={s.stepLabel}>{label}</Text>
        {hint ? <Text style={s.hint}>{hint}</Text> : null}
      </View>
      <Pressable style={s.stepBtn} onPress={() => { tick(); set(value - step) }}><Text style={s.stepGlyph}>−</Text></Pressable>
      <Text style={s.stepValue}>{value}</Text>
      <Pressable style={s.stepBtn} onPress={() => { tick(); set(value + step) }}><Text style={s.stepGlyph}>+</Text></Pressable>
    </View>
  )
}

export function Chip({ children, tone }: { children: React.ReactNode; tone?: 'gold' | 'good' | 'danger' }) {
  const color = tone === 'gold' ? C.gold : tone === 'good' ? C.good : tone === 'danger' ? C.danger : C.text
  return <View style={s.chip}><Text style={{ color, fontWeight: '700', fontSize: 12 }}>{children}</Text></View>
}

export const s = StyleSheet.create({
  btn: { paddingHorizontal: 18, paddingVertical: 11, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  btnText: { fontWeight: '800', fontSize: 14 },
  input: { backgroundColor: 'rgba(255,255,255,0.08)', borderColor: C.line, borderWidth: 1, color: C.text, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 15 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5 },
  stepLabel: { color: C.text, fontWeight: '700', fontSize: 13 },
  hint: { color: C.sub, fontSize: 11 },
  stepBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  stepGlyph: { color: C.text, fontSize: 20, fontWeight: '700', marginTop: -2 },
  stepValue: { color: C.gold, fontWeight: '800', fontSize: 16, minWidth: 46, textAlign: 'center' },
  chip: { backgroundColor: 'rgba(0,0,0,0.4)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1, borderColor: C.line },
})
