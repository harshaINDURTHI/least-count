# Least Count

Online multiplayer Least Count (2–6 players, 7 cards each, private rooms). React + TypeScript + Vite, Supabase (auth, Postgres, Realtime), Netlify.

## Setup
1. Create a Supabase project. In the SQL Editor run `001_least_count.sql`, then `002_rules_v2.sql` (both in supabase/migrations).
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
