# Least Count

Online multiplayer Least Count (2–6 players, 7 cards each, private rooms). React + TypeScript + Vite, Supabase (auth, Postgres, Realtime), Netlify.

## Setup
1. Create a Supabase project. In the SQL Editor run `001_least_count.sql`, `002_rules_v2.sql`, then `003_game_settings_and_coins.sql` (all in supabase/migrations).
2. Authentication > Providers: keep Email on. For quick testing, turn off "Confirm email".
3. Copy `.env.example` to `.env` and fill in your project URL and anon key (Settings > API).
4. `npm install && npm run dev`

## Deploy (Netlify)
Push to GitHub, import the repo in Netlify (build `npm run build`, publish `dist`, already in netlify.toml).
Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` under Site settings > Environment variables, then redeploy.

## Rules implemented
- 7 cards each from a 52-card deck, plus one open card. Each round a random rank is the joker: every card of that rank is worth 0. A = 1, J/Q/K = 10.
- On your turn discard one or more cards of the same rank, then draw from the deck or take the open card.
- If your discard matches the rank of the open card, you may drop it (one or several) and draw nothing.
- "Show" at the start of your turn with 10 or fewer. Lowest hand scores 0, others add their hand total; if someone ties or beats the caller, the caller adds 40.
- Players see only each other's card counts. Your own score is visible to you during play, and everyone's once the round ends.
- The deck and hands are unreadable from the browser; all moves are validated by server-side functions.

## Rules added in migration 003
- Room settings chosen by the host: game total score (default 200), full count (80), open drop (20), middle drop (40), tie value (1), bet in coins and theme.
- Starting player rotates by seat order each round (eliminated players are skipped).
- Reaching the game total score puts a player out; they stay in the room as a spectator. Running totals are visible to everyone in the room.
- Drop on your turn: open drop before your first turn, middle drop after it. If everyone else drops, the last player wins the round.
- Show: lowest hand wins with 0. If the caller ties the lowest hand, the caller and each tied player get the tie value instead. If someone beats the caller, the caller takes the full count.
- Coins: every player starts with 500. The bet is staked when a game starts; the last player under the game score takes the whole pot, and losers lose only their stake.
