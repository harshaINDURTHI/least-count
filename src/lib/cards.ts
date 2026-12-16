export const rank = (c: string) => c.slice(0, -1)
export const suit = (c: string) => c.slice(-1)
export const SUIT: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' }
export const val = (c: string, joker?: string | null) =>
  c === 'XJ' || rank(c) === joker ? 0 : rank(c) === 'A' ? 1 : ['J', 'Q', 'K'].includes(rank(c)) ? 10 : Number(rank(c))
export const total = (h: string[], joker?: string | null) => h.reduce((a, c) => a + val(c, joker), 0)
