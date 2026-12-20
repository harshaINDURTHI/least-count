import React, { useMemo } from 'react'
import { Pressable, StyleSheet, Text, TextInput, TextInputProps, View, ViewStyle } from 'react-native'
import { AppColors, useAppColors } from '../lib/themes'
import { tick } from '../lib/feedback'

export function Btn({ label, onPress, kind = 'plain', disabled, style }: {
  label: string; onPress: () => void; kind?: 'gold' | 'plain' | 'danger' | 'ghost'; disabled?: boolean; style?: ViewStyle
}) {
  const colors = useAppColors()
  const s = useMemo(() => makeStyles(colors), [colors])
  const bg = kind === 'gold' ? colors.gold : kind === 'danger' ? '#b91c1c' : kind === 'ghost' ? 'transparent' : colors.surfaceOverlay
  const fg = kind === 'gold' ? colors.accentInk : colors.text
  return (
    <Pressable
      disabled={disabled}
      onPress={() => { tick(); onPress() }}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [s.btn, { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 }, kind === 'ghost' && { borderWidth: 1, borderColor: colors.line }, style]}>
      <Text style={[s.btnText, { color: fg }]}>{label}</Text>
    </Pressable>
  )
}

export function Field(props: TextInputProps) {
  const colors = useAppColors()
  const s = useMemo(() => makeStyles(colors), [colors])
  return <TextInput
    placeholderTextColor={colors.sub}
    {...props}
    accessibilityLabel={props.accessibilityLabel ?? props.placeholder}
    style={[s.input, props.style]}
  />
}

export function Stepper({ label, hint, value, min, max, step, onChange }: {
  label: string; hint?: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void
}) {
  const colors = useAppColors()
  const s = useMemo(() => makeStyles(colors), [colors])
  const set = (n: number) => onChange(Math.max(min, Math.min(max, n)))
  return (
    <View style={s.stepper}>
      <View style={{ flex: 1 }}>
        <Text style={s.stepLabel}>{label}</Text>
        {hint ? <Text style={s.hint}>{hint}</Text> : null}
      </View>
      <Pressable
        style={[s.stepBtn, value <= min && s.stepBtnDisabled]}
        disabled={value <= min}
        accessibilityRole="button"
        accessibilityLabel={`Decrease ${label}`}
        accessibilityState={{ disabled: value <= min }}
        onPress={() => { tick(); set(value - step) }}
      >
        <Text style={s.stepGlyph}>−</Text>
      </Pressable>
      <Text style={s.stepValue} accessibilityLiveRegion="polite">{value}</Text>
      <Pressable
        style={[s.stepBtn, value >= max && s.stepBtnDisabled]}
        disabled={value >= max}
        accessibilityRole="button"
        accessibilityLabel={`Increase ${label}`}
        accessibilityState={{ disabled: value >= max }}
        onPress={() => { tick(); set(value + step) }}
      >
        <Text style={s.stepGlyph}>+</Text>
      </Pressable>
    </View>
  )
}

export function Chip({ children, tone }: { children: React.ReactNode; tone?: 'gold' | 'good' | 'danger' }) {
  const colors = useAppColors()
  const s = useMemo(() => makeStyles(colors), [colors])
  const color = tone === 'gold' ? colors.gold : tone === 'good' ? colors.good : tone === 'danger' ? colors.danger : colors.text
  return <View style={s.chip}><Text style={{ color, fontWeight: '700', fontSize: 12 }}>{children}</Text></View>
}

const makeStyles = (colors: AppColors) => StyleSheet.create({
  btn: { minHeight: 48, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  btnText: { fontWeight: '800', fontSize: 14 },
  input: { minHeight: 48, backgroundColor: colors.surfaceOverlay, borderColor: colors.line, borderWidth: 1, color: colors.text, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 15 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5 },
  stepLabel: { color: colors.text, fontWeight: '700', fontSize: 13 },
  hint: { color: colors.sub, fontSize: 11 },
  stepBtn: { width: 48, height: 48, borderRadius: 16, backgroundColor: colors.surfaceOverlay, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  stepBtnDisabled: { opacity: 0.42 },
  stepGlyph: { color: colors.text, fontSize: 20, fontWeight: '700', marginTop: -2 },
  stepValue: { color: colors.gold, fontWeight: '800', fontSize: 16, minWidth: 46, textAlign: 'center' },
  chip: { backgroundColor: colors.panel, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1, borderColor: colors.line },
})
