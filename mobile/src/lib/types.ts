export type Room = {
  id: string; code: string; host: string
  status: 'lobby' | 'playing' | 'finished' | 'ended'
  turn: string | null; round: number; joker: string | null
  pile: string[]; deck_count: number; result: RoundResult | null
  game_score: number; full_count: number; open_drop: number; middle_drop: number
  tie_value: number; bet: number; pot: number; theme: string
}
export type Player = {
  user_id: string; name: string; seat: number; card_count: number
  out: boolean; dropped: boolean; has_played: boolean; in_round: boolean; round_pts: number
}
export type RoundResult = {
  caller: string | null
  hands: Record<string, string[]>
  totals: Record<string, number>
  added: Record<string, number>
  winners: string[]
  tied: string[]
  dropped: string[]
  eliminated?: string[]
  game_over?: boolean
  game_winners?: string[]
  pot?: number
  share?: number
}
export type Profile = {
  username: string; coins: number; games: number; wins: number; games_played: number; game_wins: number
}
export type LedgerRow = { id: number; delta: number; reason: string; room_code: string | null; created_at: string }
export type Settings = {
  p_game_score: number; p_full_count: number; p_open_drop: number; p_middle_drop: number
  p_tie_value: number; p_bet: number; p_theme: string
}
