# Least Count

Online multiplayer Least Count (2–6 players, 7 cards each, private rooms). React + TypeScript + Vite, Supabase (auth, Postgres, Realtime), Netlify.

## Setup
1. In your existing Supabase project, run `005_least_count_schema.sql`, `006_multiplayer_hardening.sql`, `007_admin_list_email_cast.sql`, `008_room_show_limit.sql`, `009_round_continuation.sql`, `010_player_reactions.sql`, `011_turn_timer.sql`, `012_spectator_exit.sql`, `013_shared_app_theme.sql`, and `014_quit_spectate_and_exit_room.sql` in the SQL Editor, in order. This creates a fresh `least_count` schema and leaves old `public` tables and game data untouched. Existing Auth users receive new profiles with default stats/coins and generated usernames; no historical game/profile data is copied. The migration switches the Auth profile trigger to the new schema, so update/redeploy clients as part of this cutover. If you have already applied migrations through `013`, run only `014_quit_spectate_and_exit_room.sql`; if you have applied through `012`, run `013_shared_app_theme.sql` and then `014_quit_spectate_and_exit_room.sql`. Do not rerun `005` or `006`.
2. Authentication > Providers: keep Email on. For quick testing, turn off "Confirm email".
3. Copy `.env.example` to `.env` and fill in your project URL and anon key (Settings > API).
4. `npm install && npm run dev`
5. In Supabase **Project Settings > API > Exposed schemas**, add `least_count`. The app clients now use this schema by default.

## Deploy (Netlify)
Push to GitHub, import the repo in Netlify (build `npm run build`, publish `dist`, already in netlify.toml).
Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` under Site settings > Environment variables, then redeploy.

## Admin dashboard
1. The admin tables and policies are created by `005_least_count_schema.sql`, hardened by `006_multiplayer_hardening.sql`, and the admin user listing is fixed by `007_admin_list_email_cast.sql`.
2. In Authentication > Users, copy the UUID of the account that should be an administrator. Grant access in the SQL Editor:
   ```sql
   insert into least_count.admin_users (user_id) values ('AUTH_USER_UUID');
   ```
   Admin grants are intentionally not editable from the app. Sign into the web app with this account; the Admin dashboard button appears in the lobby and game.
3. From the repository root, link the Supabase CLI to your project and deploy the protected account-management function:
   ```powershell
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase functions deploy admin-users
   ```
   Supabase Edge Functions provide the server-side service-role key. Never put that key in a web or mobile environment variable.

The dashboard can invite players, edit profiles and app records, and disable/re-enable player accounts. Accounts are disabled rather than permanently deleted. Remove a player from any lobby or active game before disabling them; ended-room membership is cleaned up while preserving the recorded game result. Admins can manage rooms, players, hands, decks, scores, and coin-ledger records. Database row-level security checks admin access; the account-management function separately verifies the caller before using the service role.

Admins can also set the shared application background and accent in the dashboard. These colors update for signed-in web and mobile users in real time; text and panel colors are derived automatically. This is separate from the table felt selected for each room. Mobile builds require the theme migration to be applied and the app to be rebuilt to include the feature.

The app reads the entire room state with one authorized `room_snapshot` RPC instead of four table reads on a fixed polling timer. Realtime changes are debounced into one refresh; mobile app resume and browser focus trigger a refresh if an event was missed. Migration `009_round_continuation.sql` adds the between-round Continue/Quit vote and prevents the host from starting until all remaining room members respond. Migration `010_player_reactions.sql` adds live emoji reactions to player profiles. Migration `011_turn_timer.sql` adds a configurable 10–60 second turn timer; when time expires, the server adds one card to the current player's hand and passes the turn. Migration `012_spectator_exit.sql` adds the original active-round spectate RPC. Migration `013_shared_app_theme.sql` adds the admin-managed application colors and enables realtime theme updates. Migration `014_quit_spectate_and_exit_room.sql` moves the spectate action to the results-screen Quit choice, which keeps players in the room as no-penalty spectators, and adds a separate Exit room action that returns to the lobby and removes membership after an active round settles.

Mobile voice chat uses LiveKit Cloud. Create a LiveKit project, then set the server-side secrets and deploy the token endpoint from the repository root:
```powershell
npx supabase secrets set LIVEKIT_URL=wss://YOUR_PROJECT.livekit.cloud LIVEKIT_API_KEY=YOUR_API_KEY LIVEKIT_API_SECRET=YOUR_API_SECRET
npx supabase functions deploy livekit-token
```
Keep the LiveKit API secret out of the app and source control. The app asks for microphone access when joining a room and starts unmuted; players can mute at any time. Native LiveKit code is not supported in Expo Go, so create a new APK with `cd mobile; npx eas-cli@latest build --platform android --profile preview`. Do not rerun `001`–`004`. Older deployed app versions still target `public`; replace them with builds using the new `least_count` schema.

## Rules implemented
- 7 cards each from a 52-card deck, plus one open card. Each round a random rank is the joker: every card of that rank is worth 0. A = 1, J/Q/K = 10.
- On your turn discard one or more cards of the same rank, then draw from the deck or take the open card.
- If your discard matches the rank of the open card, you may drop it (one or several) and draw nothing.
- The host chooses a SHOW threshold of 7–10 points (default 10) when creating a room. Players may call SHOW at the start of their turn when their hand total is at or below that threshold; the server enforces the room's value.
- The host chooses a turn timer from 10–60 seconds (default 60). On timeout, the current player draws one card without discarding and their turn passes; when the deck is empty, the discard pile is recycled while its visible top card is retained.
- During an active round, Exit game removes the player's hand and lets them watch the rest of the round in the same room without a score penalty. The regular Drop action remains separate and applies its configured penalty.
- Players see only each other's card counts. Your own score is visible to you during play, and everyone's once the round ends.
- The deck and hands are unreadable from the browser; all moves are validated by server-side functions.

## Rules added in migration 003
- Room settings chosen by the host: game total score (default 200), full count (80), open drop (20), middle drop (40), tie value (1), SHOW threshold (7–10, default 10), bet in coins and theme.
- Starting player rotates by seat order each round (eliminated players are skipped).
- Reaching the game total score puts a player out; they stay in the room as a spectator. Running totals are visible to everyone in the room.
- Drop on your turn: open drop before your first turn, middle drop after it. If everyone else drops, the last player wins the round.
- Show: lowest hand wins with 0. If the caller ties the lowest hand, the caller and each tied player get the tie value instead. If someone beats the caller, the caller takes the full count.
- Coins: every player starts with 500. The bet is staked when a game starts; the last player under the game score takes the whole pot, and losers lose only their stake.
