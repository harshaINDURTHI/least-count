export type AppThemeSettings = { background: string; accent: string }

export const DEFAULT_APP_THEME: AppThemeSettings = {
  background: '#0b1f17',
  accent: '#f5c451',
}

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
  const value = luminance(hex)
  const lightRatio = 1.05 / (value + 0.05)
  const darkRatio = (value + 0.05) / 0.05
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

export function appThemeCssVariables(settings: AppThemeSettings) {
  const background = isHexColor(settings.background) ? settings.background : DEFAULT_APP_THEME.background
  const accent = isHexColor(settings.accent) ? settings.accent : DEFAULT_APP_THEME.accent
  const text = contrastText(background)
  const isDark = luminance(background) < 0.45
  const panel = mix(background, isDark ? '#ffffff' : '#000000', isDark ? 0.07 : 0.08)
  return {
    '--color-bg': background,
    '--color-surface': panel,
    '--color-surface-raised': mix(background, isDark ? '#ffffff' : '#000000', isDark ? 0.12 : 0.14),
    '--color-felt': mix(background, accent, 0.15),
    '--color-text': text,
    '--color-muted': mix(text, background, 0.36),
    '--color-accent': accent,
    '--color-accent-ink': contrastText(accent),
    '--color-border': rgba(text, 0.16),
    '--color-border-accent': rgba(accent, 0.4),
    '--color-accent-soft': rgba(accent, 0.12),
    '--color-surface-overlay': rgba(text, 0.08),
    '--color-accent-hover': mix(accent, contrastText(accent), 0.18),
    '--color-glow': rgba(accent, 0.08),
  }
}

export function applyAppTheme(settings: AppThemeSettings) {
  const root = document.documentElement
  const variables = appThemeCssVariables(settings)
  for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value)
  root.style.colorScheme = luminance(settings.background) < 0.45 ? 'dark' : 'light'
}
