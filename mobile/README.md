# Least Count (Android, Expo / React Native)

Landscape-only mobile client for the Least Count game. It uses the same Supabase project as the web app, so run
`supabase/migrations/001`, `002` and `003` first.

## Run
1. `cp .env.example .env` and fill in `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
2. `npm install`
3. `npx expo start`, then press `a` for an Android emulator, or scan the QR code with Expo Go on a phone.

## Play
Select cards by tapping, or drag a card (selected cards travel together) onto:
- **Draw** (the deck): discard, then draw from the deck.
- **Take open card**: discard, then take the open card.
- **Drop, no draw**: only when your discard matches the open card's rank.
Tapping a zone with cards selected does the same. **SHOW** appears when your hand is 10 points or fewer.
The hamburger menu holds your profile, coins, statistics, coin history, card themes, leaderboard and the
drop / leave actions.

## Build an APK
`npx eas build -p android --profile preview` (needs a free Expo account).
