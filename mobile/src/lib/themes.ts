import { createContext, useContext } from 'react'

export type Felt = { id: string; name: string; top: string; bottom: string; rail: string; accent: string }
export type Back = { id: string; name: string; bg: string; line: string; glyph: string }
export type Face = { id: string; name: string; bg: string; black: string; red: string; border: string }

export const FELTS: Felt[] = [
  { id: 'classic', name: 'Classic green', top: '#14532d', bottom: '#052e16', rail: '#3b2412', accent: '#f5c451' },
  { id: 'midnight', name: 'Midnight blue', top: '#1e3a8a', bottom: '#0b1437', rail: '#1f2937', accent: '#7dd3fc' },
  { id: 'ruby', name: 'Ruby red', top: '#9f1239', bottom: '#4c0519', rail: '#2a1215', accent: '#fcd34d' },
  { id: 'royal', name: 'Royal purple', top: '#6d28d9', bottom: '#2e1065', rail: '#1e1b2e', accent: '#f0abfc' },
  { id: 'slate', name: 'Slate', top: '#334155', bottom: '#0f172a', rail: '#111827', accent: '#34d399' },
]
export const BACKS: Back[] = [
  { id: 'crimson', name: 'Crimson', bg: '#b91c1c', line: '#fecaca', glyph: '♠' },
  { id: 'navy', name: 'Navy', bg: '#1e3a8a', line: '#bfdbfe', glyph: '♦' },
  { id: 'gold', name: 'Gold', bg: '#92400e', line: '#fde68a', glyph: '✦' },
  { id: 'jade', name: 'Jade', bg: '#065f46', line: '#a7f3d0', glyph: '♣' },
  { id: 'noir', name: 'Noir', bg: '#111827', line: '#9ca3af', glyph: '♥' },
]
export const FACES: Face[] = [
  { id: 'classic', name: 'Classic', bg: '#ffffff', black: '#111827', red: '#dc2626', border: '#d1d5db' },
  { id: 'ivory', name: 'Ivory', bg: '#fdf6e3', black: '#3b2f1e', red: '#b4412b', border: '#d6c8a4' },
  { id: 'dark', name: 'Dark mode', bg: '#1f2937', black: '#e5e7eb', red: '#fb7185', border: '#4b5563' },
]

export const feltOf = (id: string | undefined | null) => FELTS.find(f => f.id === id) ?? FELTS[0]
export const backOf = (id: string) => BACKS.find(b => b.id === id) ?? BACKS[0]
export const faceOf = (id: string) => FACES.find(f => f.id === id) ?? FACES[0]

export type Prefs = { back: string; face: string; felt: string; soundEnabled: boolean }
export const DEFAULT_PREFS: Prefs = { back: 'crimson', face: 'classic', felt: 'classic', soundEnabled: false }
export const PrefsContext = createContext<{ prefs: Prefs; setPrefs: (p: Partial<Prefs>) => void }>({
  prefs: DEFAULT_PREFS, setPrefs: () => {},
})
export const usePrefs = () => useContext(PrefsContext)

export type AppThemeSettings = { background: string; accent: string }
export type AppColors = {
  bg: string; panel: string; panelSolid: string; panelRaised: string; text: string; sub: string
  gold: string; accentInk: string; danger: string; good: string; line: string; accentLine: string
  accentSoft: string; surfaceOverlay: string
}

export const DEFAULT_APP_THEME: AppThemeSettings = { background: '#0b1f17', accent: '#f5c451' }

export const isHexColor = (value: unknown): value is string =>
  typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)

const rgb = (hex: string) => {
  const value = hex.slice(1)
  return [0, 2, 4].map(index => parseInt(value.slice(index, index + 2), 16))
}

const luminance = (hex: string) => {
  const channels = rgb(hex).map(value => {
    const channel = value / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
}

const contrastText = (hex: string) => {
  const lightRatio = 1.05 / (luminance(hex) + 0.05)
  const darkRatio = (luminance(hex) + 0.05) / 0.05
  return lightRatio >= darkRatio ? '#f8fafc' : '#111827'
}

const mix = (first: string, second: string, amount: number) => {
  const a = rgb(first)
  const b = rgb(second)
  return `#${a.map((value, index) => Math.round(value + (b[index] - value) * amount).toString(16).padStart(2, '0')).join('')}`
}

const rgba = (hex: string, alpha: number) => {
  const [red, green, blue] = rgb(hex)
  return `rgba(${red},${green},${blue},${alpha})`
}

export function appColorsFromSettings(settings: AppThemeSettings): AppColors {
  const background = isHexColor(settings.background) ? settings.background : DEFAULT_APP_THEME.background
  const accent = isHexColor(settings.accent) ? settings.accent : DEFAULT_APP_THEME.accent
  const text = contrastText(background)
  const isDark = luminance(background) < 0.45
  const panelSolid = mix(background, isDark ? '#ffffff' : '#000000', isDark ? 0.07 : 0.08)
  return {
    bg: background,
    panel: `rgba(${isDark ? '0,0,0' : '255,255,255'},0.45)`,
    panelSolid,
    panelRaised: mix(background, isDark ? '#ffffff' : '#000000', isDark ? 0.12 : 0.14),
    text,
    sub: mix(text, background, 0.36),
    gold: accent,
    accentInk: contrastText(accent),
    danger: '#f87171',
    good: '#4ade80',
    line: rgba(text, 0.16),
    accentLine: rgba(accent, 0.4),
    accentSoft: rgba(accent, 0.12),
    surfaceOverlay: rgba(text, 0.08),
  }
}

export const DEFAULT_APP_COLORS = appColorsFromSettings(DEFAULT_APP_THEME)
export const AppThemeContext = createContext<AppColors>(DEFAULT_APP_COLORS)
export const useAppColors = () => useContext(AppThemeContext)
export const C = DEFAULT_APP_COLORS
