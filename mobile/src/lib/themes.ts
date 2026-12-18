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

export type Prefs = { back: string; face: string; felt: string }
export const DEFAULT_PREFS: Prefs = { back: 'crimson', face: 'classic', felt: 'classic' }
export const PrefsContext = createContext<{ prefs: Prefs; setPrefs: (p: Partial<Prefs>) => void }>({
  prefs: DEFAULT_PREFS, setPrefs: () => {},
})
export const usePrefs = () => useContext(PrefsContext)

export const C = {
  bg: '#0b1f17', panel: 'rgba(0,0,0,0.45)', panelSolid: '#10241b', text: '#f8fafc', sub: '#9fb3a8',
  gold: '#f5c451', danger: '#f87171', good: '#4ade80', line: 'rgba(255,255,255,0.14)',
}
