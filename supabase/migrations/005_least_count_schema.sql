create schema if not exists least_count;
grant usage on schema least_count to authenticated;
grant usage on schema least_count to service_role;

create table least_count.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (length(trim(username)) between 1 and 24),
  coins integer not null default 500 check (coins >= 0),
  games integer not null default 0 check (games >= 0),
  wins integer not null default 0 check (wins >= 0),
  games_played integer not null default 0 check (games_played >= 0),
  game_wins integer not null default 0 check (game_wins >= 0),
  is_disabled boolean not null default false
);

create table least_count.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9]{5}$'),
  host uuid not null references least_count.profiles(id),
  status text not null default 'lobby' check (status in ('lobby', 'playing', 'finished', 'ended')),
  turn uuid references least_count.profiles(id),
  round integer not null default 0 check (round >= 0),
  joker text,
  pile jsonb not null default '[]'::jsonb,
  deck_count integer not null default 0 check (deck_count >= 0),
  result jsonb,
  game_score integer not null default 200 check (game_score between 50 and 1000),
  full_count integer not null default 80 check (full_count between 0 and game_score),
  open_drop integer not null default 20 check (open_drop between 0 and game_score),
  middle_drop integer not null default 40 check (middle_drop between 0 and game_score),
  tie_value integer not null default 1 check (tie_value between 0 and game_score),
  bet integer not null default 0 check (bet >= 0),
  theme text not null default 'classic' check (length(theme) between 1 and 30),
  pot integer not null default 0 check (pot >= 0),
  starter_seat integer not null default -1
);

create table least_count.room_players (
  room_id uuid not null references least_count.rooms(id) on delete cascade,
  user_id uuid not null references least_count.profiles(id) on delete cascade,
  name text not null,
  seat integer not null check (seat between 0 and 5),
  card_count integer not null default 0 check (card_count >= 0),
  out boolean not null default false,
  dropped boolean not null default false,
  has_played boolean not null default false,
  in_round boolean not null default false,
  round_pts integer not null default 0 check (round_pts >= 0),
  primary key (room_id, user_id),
  unique (room_id, seat)
);

create table least_count.hands (
  room_id uuid not null references least_count.rooms(id) on delete cascade,
  user_id uuid not null references least_count.profiles(id) on delete cascade,
  cards jsonb not null default '[]'::jsonb,
  primary key (room_id, user_id)
);

create table least_count.room_secrets (
  room_id uuid primary key references least_count.rooms(id) on delete cascade,
  deck jsonb not null default '[]'::jsonb
);

create table least_count.scores (
  room_id uuid not null references least_count.rooms(id) on delete cascade,
  user_id uuid not null references least_count.profiles(id) on delete cascade,
  score integer not null default 0 check (score >= 0),
  primary key (room_id, user_id)
);

create table least_count.coin_ledger (
  id bigint generated always as identity primary key,
  user_id uuid not null references least_count.profiles(id) on delete cascade,
  room_id uuid references least_count.rooms(id) on delete set null,
  room_code text,
  delta integer not null,
  reason text not null check (length(trim(reason)) > 0),
  created_at timestamptz not null default now()
);

create table least_count.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index rooms_host_idx on least_count.rooms(host);
create index room_players_user_idx on least_count.room_players(user_id);
create index scores_user_idx on least_count.scores(user_id);
create index coin_ledger_user_created_idx on least_count.coin_ledger(user_id, created_at desc);

alter table least_count.profiles enable row level security;
alter table least_count.rooms enable row level security;
alter table least_count.room_players enable row level security;
alter table least_count.hands enable row level security;
alter table least_count.room_secrets enable row level security;
alter table least_count.scores enable row level security;
alter table least_count.coin_ledger enable row level security;
alter table least_count.admin_users enable row level security;

create function least_count.is_admin()
returns boolean language sql stable security definer
set search_path = least_count, pg_temp
as $$
  select exists (
    select 1 from least_count.admin_users a
    join least_count.profiles p on p.id = a.user_id
    where a.user_id = auth.uid() and not p.is_disabled
  )
$$;

create function least_count.is_member(p_room uuid)
returns boolean language sql stable security definer
set search_path = least_count, pg_temp
as $$
  select exists (
    select 1 from least_count.room_players rp
    join least_count.profiles p on p.id = rp.user_id
    where rp.room_id = p_room and rp.user_id = auth.uid() and not p.is_disabled
  )
$$;

create function least_count.assert_active_user()
returns uuid language plpgsql stable security definer
set search_path = least_count, pg_temp
as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null or not exists (select 1 from least_count.profiles where id = v_user and not is_disabled) then
    raise exception 'Active authenticated profile required';
  end if;
  return v_user;
end
$$;

create policy profiles_read_authenticated on least_count.profiles
  for select to authenticated using ((id = auth.uid() and not is_disabled) or least_count.is_admin());
create policy rooms_read_members on least_count.rooms
  for select to authenticated using (least_count.is_member(id));
create policy players_read_members on least_count.room_players
  for select to authenticated using (least_count.is_member(room_id));
create policy own_hand_read on least_count.hands
  for select to authenticated using (
    user_id = auth.uid() and least_count.is_member(room_id)
  );
create policy scores_read_members on least_count.scores
  for select to authenticated using (least_count.is_member(room_id));
create policy own_ledger_read on least_count.coin_ledger
  for select to authenticated using (
    user_id = auth.uid() and exists (
      select 1 from least_count.profiles p where p.id = auth.uid() and not p.is_disabled
    )
  );
create policy own_admin_grant_read on least_count.admin_users
  for select to authenticated using (user_id = auth.uid());

insert into least_count.profiles(id, username)
select u.id,
  left(coalesce(nullif(trim(u.raw_user_meta_data->>'username'), ''), nullif(split_part(u.email, '@', 1), ''), 'player'), 15)
    || '-' || left(u.id::text, 8)
from auth.users u
on conflict (id) do nothing;

create function least_count.handle_new_user()
returns trigger language plpgsql security definer
set search_path = least_count, auth, pg_temp
as $$
declare v_username text;
begin
  v_username := coalesce(
    nullif(trim(new.raw_user_meta_data->>'username'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'player-' || left(new.id::text, 8)
  );
  v_username := left(v_username, 24);
  if exists (select 1 from least_count.profiles where username = v_username) then
    v_username := left(v_username, 15) || '-' || left(new.id::text, 8);
  end if;
  insert into least_count.profiles(id, username) values (new.id, v_username);
  return new;
end
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger least_count_on_auth_user_created
  after insert on auth.users
  for each row execute function least_count.handle_new_user();

create function least_count.card_rank(p_card text)
returns text language sql immutable
as $$ select case when p_card = 'XJ' then 'XJ' else left(p_card, length(p_card) - 1) end $$;

create function least_count.card_value(p_card text, p_joker text)
returns integer language sql immutable
as $$
  select case
    when p_card = 'XJ' or least_count.card_rank(p_card) = p_joker then 0
    when least_count.card_rank(p_card) = 'A' then 1
    when least_count.card_rank(p_card) in ('J', 'Q', 'K') then 10
    else least_count.card_rank(p_card)::integer
  end
$$;

create function least_count.hand_total(p_cards jsonb, p_joker text)
returns integer language sql immutable
as $$
  select coalesce(sum(least_count.card_value(card, p_joker)), 0)::integer
  from jsonb_array_elements_text(p_cards) as cards(card)
$$;

create function least_count.slice_json(p_array jsonb, p_skip integer, p_count integer)
returns jsonb language sql immutable
as $$
  select coalesce(jsonb_agg(value order by ordinal), '[]'::jsonb)
  from jsonb_array_elements(p_array) with ordinality as items(value, ordinal)
  where ordinal > p_skip and ordinal <= p_skip + p_count
$$;

create function least_count.new_deck()
returns jsonb language sql volatile
as $$
  select jsonb_agg(rank || suit order by random())
  from unnest(array['A','2','3','4','5','6','7','8','9','10','J','Q','K']) as ranks(rank)
  cross join unnest(array['S','H','D','C']) as suits(suit)
$$;

create function least_count.create_room(
  p_game_score integer default 200, p_full_count integer default 80,
  p_open_drop integer default 20, p_middle_drop integer default 40,
  p_tie_value integer default 1, p_bet integer default 0, p_theme text default 'classic'
) returns uuid language plpgsql security definer
set search_path = least_count, pg_temp
as $$
declare v_user uuid := least_count.assert_active_user(); v_name text; v_balance integer; v_id uuid; v_code text;
begin
  select username, coins into v_name, v_balance from least_count.profiles where id = v_user;
  if p_game_score not between 50 and 1000 then raise exception 'Game score must be between 50 and 1000'; end if;
  if p_full_count not between 0 and p_game_score or p_open_drop not between 0 and p_game_score or p_middle_drop not between 0 and p_game_score then raise exception 'Penalties must be between 0 and the game score'; end if;
  if p_tie_value not between 0 and p_game_score then raise exception 'Tie value must be between 0 and the game score'; end if;
  if p_bet < 0 or p_bet > v_balance then raise exception 'Invalid bet or insufficient coins'; end if;
  if coalesce(length(trim(p_theme)), 0) not between 1 and 30 then raise exception 'Invalid theme'; end if;
  loop
    v_code := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 5));
    exit when not exists (select 1 from least_count.rooms where code = v_code);
  end loop;
  insert into least_count.rooms(code, host, game_score, full_count, open_drop, middle_drop, tie_value, bet, theme)
    values(v_code, v_user, p_game_score, p_full_count, p_open_drop, p_middle_drop, p_tie_value, p_bet, p_theme)
    returning id into v_id;
  insert into least_count.room_players(room_id, user_id, name, seat) values(v_id, v_user, v_name, 0);
  insert into least_count.scores(room_id, user_id) values(v_id, v_user);
  return v_id;
end
$$;

create function least_count.join_room(p_code text)
returns uuid language plpgsql security definer
set search_path = least_count, pg_temp
as $$
declare v_user uuid := least_count.assert_active_user(); v_room least_count.rooms%rowtype; v_name text; v_balance integer; v_seat integer;
begin
  select * into v_room from least_count.rooms where code = upper(trim(p_code)) for update;
  if not found then raise exception 'Room not found'; end if;
  if exists (select 1 from least_count.room_players where room_id = v_room.id and user_id = v_user) then return v_room.id; end if;
  if v_room.status not in ('lobby', 'ended') then raise exception 'Game already started'; end if;
  select seat into v_seat
  from generate_series(0, 5) as seats(seat)
  where not exists (
    select 1 from least_count.room_players rp where rp.room_id = v_room.id and rp.seat = seats.seat
  )
  order by seat limit 1;
  if v_seat is null then raise exception 'Room is full'; end if;
  select username, coins into v_name, v_balance from least_count.profiles where id = v_user;
  if v_balance < v_room.bet then raise exception 'Insufficient coins for this room bet'; end if;
  if v_room.status = 'ended' and exists (
    select 1 from least_count.profiles where id = v_room.host and is_disabled
  ) then
    update least_count.rooms set host = v_user where id = v_room.id;
  end if;
  insert into least_count.room_players(room_id, user_id, name, seat) values(v_room.id, v_user, v_name, v_seat);
  insert into least_count.scores(room_id, user_id) values(v_room.id, v_user) on conflict do nothing;
  return v_room.id;
end
$$;

create function least_count.leave_room(p_room uuid)
returns void language plpgsql security definer
set search_path = least_count, pg_temp
as $$
declare v_room least_count.rooms%rowtype;
begin
  perform least_count.assert_active_user();
  select * into v_room from least_count.rooms where id = p_room for update;
  if not found or v_room.status not in ('lobby','ended') or v_room.host = auth.uid() then
    raise exception 'You can only leave between games; the host cannot leave';
  end if;
  delete from least_count.scores where room_id = p_room and user_id = auth.uid();
  delete from least_count.hands where room_id = p_room and user_id = auth.uid();
  delete from least_count.room_players where room_id = p_room and user_id = auth.uid();
end
$$;

create function least_count.settle_game(p_room uuid, p_result jsonb)
returns void language plpgsql security definer
set search_path = least_count, pg_temp
as $$
declare v_room least_count.rooms%rowtype; v_winners uuid[]; v_share integer := 0; v_remainder integer := 0; v_min integer; i integer;
begin
  select * into v_room from least_count.rooms where id = p_room for update;
  select array_agg(user_id order by seat) into v_winners from least_count.room_players where room_id = p_room and not out;
  if v_winners is null then
    select min(score) into v_min from least_count.scores where room_id = p_room;
    select array_agg(user_id order by user_id) into v_winners from least_count.scores where room_id = p_room and score = v_min;
  end if;
  perform p.id
  from least_count.profiles p
  join least_count.room_players rp on rp.user_id = p.id
  where rp.room_id = p_room
  order by p.id
  for update of p;
  if v_room.pot > 0 and cardinality(v_winners) > 0 then
    v_share := v_room.pot / cardinality(v_winners);
    v_remainder := v_room.pot - v_share * cardinality(v_winners);
    for i in 1..cardinality(v_winners) loop
      update least_count.profiles set coins = coins + v_share + case when i = 1 then v_remainder else 0 end where id = v_winners[i];
      insert into least_count.coin_ledger(user_id, room_id, room_code, delta, reason)
      values(v_winners[i], p_room, v_room.code, v_share + case when i = 1 then v_remainder else 0 end, 'win');
    end loop;
  end if;
  update least_count.profiles set games_played = games_played + 1
  where id in (select user_id from least_count.room_players where room_id = p_room);
  update least_count.profiles set game_wins = game_wins + 1 where id = any(v_winners);
  update least_count.rooms set status = 'ended', turn = null,
    result = p_result || jsonb_build_object('game_over', true, 'game_winners', to_jsonb(v_winners), 'pot', v_room.pot, 'share', v_share)
  where id = p_room;
end
$$;

create function least_count.finish_round(p_room uuid, p_result jsonb)
returns void language plpgsql security definer
set search_path = least_count, pg_temp
as $$
declare v_room least_count.rooms%rowtype; v_eliminated jsonb; v_active integer;
begin
  select * into v_room from least_count.rooms where id = p_room for update;
  with eliminated as (
    update least_count.room_players rp set out = true
    from least_count.scores s
    where rp.room_id = p_room and s.room_id = p_room and s.user_id = rp.user_id and s.score >= v_room.game_score and not rp.out
    returning rp.user_id
  ) select coalesce(jsonb_agg(user_id), '[]'::jsonb) into v_eliminated from eliminated;
  p_result := p_result || jsonb_build_object('eliminated', v_eliminated);
  update least_count.profiles set games = games + 1
  where id in (select user_id from least_count.room_players where room_id = p_room and in_round);
  update least_count.profiles set wins = wins + 1
  where id in (select (value #>> '{}')::uuid from jsonb_array_elements(p_result->'winners') as winners(value));
  select count(*) into v_active from least_count.room_players where room_id = p_room and not out;
  if v_active >= 2 then
    update least_count.rooms set status = 'finished', turn = null, result = p_result where id = p_room;
  else
    perform least_count.settle_game(p_room, p_result);
  end if;
end
$$;

create function least_count.start_game(p_room uuid)
returns void language plpgsql security definer
set search_path = least_count, pg_temp
as $$
declare v_room least_count.rooms%rowtype; v_deck jsonb; v_player record; v_count integer; v_index integer := 0;
  v_new boolean; v_round integer; v_previous integer; v_seat integer; v_first uuid; v_joker text; v_pot integer;
begin
  perform least_count.assert_active_user();
  select * into v_room from least_count.rooms where id = p_room for update;
  if v_room.id is null or v_room.host is distinct from auth.uid() or v_room.status not in ('lobby','finished','ended') then raise exception 'Only the host can start'; end if;
  v_new := v_room.status in ('lobby','ended');
  v_pot := v_room.pot; v_round := v_room.round; v_previous := v_room.starter_seat;
  if v_new then
    v_round := 0; v_previous := -1;
    update least_count.room_players set out = false where room_id = p_room;
  end if;
  perform p.id
  from least_count.profiles p
  join least_count.room_players rp on rp.user_id = p.id
  where rp.room_id = p_room and not rp.out
  order by p.id
  for update of p;
  if exists (
    select 1 from least_count.room_players rp
    join least_count.profiles p on p.id = rp.user_id
    where rp.room_id = p_room and not rp.out and p.is_disabled
  ) then raise exception 'Remove disabled players before starting a new round'; end if;
  if v_new then
    update least_count.scores set score = 0 where room_id = p_room;
    select count(*) into v_count from least_count.room_players where room_id = p_room;
    if v_count < 2 then raise exception 'Need at least 2 players'; end if;
    if v_room.bet > 0 then
      if exists (select 1 from least_count.room_players rp join least_count.profiles p on p.id = rp.user_id where rp.room_id = p_room and p.coins < v_room.bet) then
        raise exception 'A player does not have enough coins for the bet';
      end if;
      update least_count.profiles set coins = coins - v_room.bet where id in (select user_id from least_count.room_players where room_id = p_room);
      insert into least_count.coin_ledger(user_id, room_id, room_code, delta, reason)
        select user_id, p_room, v_room.code, -v_room.bet, 'stake' from least_count.room_players where room_id = p_room;
    end if;
    v_pot := v_room.bet * v_count;
  end if;
  select count(*) into v_count from least_count.room_players where room_id = p_room and not out;
  if v_count < 2 then raise exception 'Need at least 2 active players'; end if;
  select seat into v_seat from least_count.room_players where room_id = p_room and not out and seat > v_previous order by seat limit 1;
  if v_seat is null then select min(seat) into v_seat from least_count.room_players where room_id = p_room and not out; end if;
  select user_id into v_first from least_count.room_players where room_id = p_room and seat = v_seat;
  v_deck := least_count.new_deck();
  v_joker := (array['A','2','3','4','5','6','7','8','9','10','J','Q','K'])[1 + floor(random()*13)::integer];
  delete from least_count.hands where room_id = p_room;
  for v_player in select user_id from least_count.room_players where room_id = p_room and not out order by seat loop
    insert into least_count.hands(room_id, user_id, cards) values(p_room, v_player.user_id, least_count.slice_json(v_deck, v_index*7, 7));
    insert into least_count.scores(room_id, user_id) values(p_room, v_player.user_id) on conflict do nothing;
    v_index := v_index + 1;
  end loop;
  update least_count.room_players set card_count = case when out then 0 else 7 end,
    has_played = false, dropped = false, round_pts = 0, in_round = not out where room_id = p_room;
  insert into least_count.room_secrets(room_id, deck) values(p_room, least_count.slice_json(v_deck, v_count*7+1, 200))
    on conflict(room_id) do update set deck = excluded.deck;
  update least_count.rooms set status = 'playing', turn = v_first, round = v_round + 1, result = null,
    joker = v_joker, starter_seat = v_seat, pot = v_pot,
    pile = least_count.slice_json(v_deck, v_count*7, 1),
    deck_count = jsonb_array_length(least_count.slice_json(v_deck, v_count*7+1, 200))
  where id = p_room;
end
$$;

create function least_count.play_turn(p_room uuid, p_idx integer[], p_source text)
returns void language plpgsql security definer
set search_path = least_count, pg_temp
as $$
declare v_room least_count.rooms%rowtype; v_hand jsonb; v_deck jsonb; v_keep jsonb := '[]'; v_discards jsonb := '[]';
  i integer; v_drawn jsonb; v_next uuid; v_seat integer;
begin
  perform least_count.assert_active_user();
  select * into v_room from least_count.rooms where id = p_room for update;
  if v_room.status <> 'playing' or v_room.turn is distinct from auth.uid() then raise exception 'Not your turn'; end if;
  if p_source is null or p_source not in ('deck','pile','none') or coalesce(cardinality(p_idx),0) = 0 then raise exception 'Invalid play'; end if;
  if not exists (
    select 1 from least_count.room_players
    where room_id = p_room and user_id = auth.uid() and not out and not dropped
  ) then raise exception 'You are not an active player in this room'; end if;
  select cards into v_hand from least_count.hands where room_id = p_room and user_id = auth.uid() for update;
  select deck into v_deck from least_count.room_secrets where room_id = p_room for update;
  if v_hand is null then raise exception 'Player hand not found'; end if;
  for i in 0..jsonb_array_length(v_hand)-1 loop
    if i = any(p_idx) then v_discards := v_discards || (v_hand->i); else v_keep := v_keep || (v_hand->i); end if;
  end loop;
  if jsonb_array_length(v_discards) <> cardinality(p_idx)
    or (select count(distinct least_count.card_rank(value #>> '{}')) from jsonb_array_elements(v_discards) as cards(value)) <> 1 then
    raise exception 'Discard cards of one rank only';
  end if;
  if p_source = 'none' then
    if jsonb_array_length(v_room.pile) = 0 or least_count.card_rank(v_room.pile->>(jsonb_array_length(v_room.pile)-1)) <> least_count.card_rank(v_discards->>0) then
      raise exception 'To skip drawing, discard a rank matching the top card';
    end if;
  elsif p_source = 'pile' then
    if jsonb_array_length(v_room.pile) = 0 then raise exception 'Pile is empty'; end if;
    v_drawn := v_room.pile->(jsonb_array_length(v_room.pile)-1);
    v_room.pile := v_room.pile - (jsonb_array_length(v_room.pile)-1);
  else
    if v_deck is null then raise exception 'Room deck is missing'; end if;
    if jsonb_array_length(v_deck) = 0 then
      if jsonb_array_length(v_room.pile) < 2 then raise exception 'No cards left to draw'; end if;
      v_deck := (select jsonb_agg(value order by random()) from jsonb_array_elements(v_room.pile - (jsonb_array_length(v_room.pile)-1)) as cards(value));
      v_room.pile := jsonb_build_array(v_room.pile->(jsonb_array_length(v_room.pile)-1));
    end if;
    v_drawn := v_deck->0;
    v_deck := least_count.slice_json(v_deck, 1, 500);
  end if;
  if v_drawn is not null then v_keep := v_keep || v_drawn; end if;
  v_room.pile := v_room.pile || v_discards;
  select seat into v_seat from least_count.room_players where room_id = p_room and user_id = auth.uid();
  select user_id into v_next from least_count.room_players where room_id = p_room and not out and not dropped
    order by (seat <= v_seat), seat limit 1;
  update least_count.hands set cards = v_keep where room_id = p_room and user_id = auth.uid();
  update least_count.room_secrets set deck = v_deck where room_id = p_room;
  update least_count.room_players set card_count = jsonb_array_length(v_keep), has_played = true where room_id = p_room and user_id = auth.uid();
  update least_count.rooms set pile = v_room.pile, deck_count = jsonb_array_length(v_deck), turn = v_next where id = p_room;
end
$$;

create function least_count.show_hand(p_room uuid)
returns void language plpgsql security definer
set search_path = least_count, pg_temp
as $$
declare v_room least_count.rooms%rowtype; v_mine integer; v_low integer; v_player record; v_points integer; v_result jsonb;
begin
  perform least_count.assert_active_user();
  select * into v_room from least_count.rooms where id = p_room for update;
  if v_room.status <> 'playing' or v_room.turn is distinct from auth.uid() then raise exception 'Not your turn'; end if;
  if not exists (
    select 1 from least_count.room_players
    where room_id = p_room and user_id = auth.uid() and not out and not dropped
  ) then raise exception 'You are not an active player in this room'; end if;
  select least_count.hand_total(cards, v_room.joker) into v_mine from least_count.hands where room_id = p_room and user_id = auth.uid();
  if v_mine > 10 then raise exception 'You need 10 points or fewer to show'; end if;
  select min(least_count.hand_total(cards, v_room.joker)) into v_low from least_count.hands where room_id = p_room and user_id <> auth.uid();
  v_result := jsonb_build_object('caller', auth.uid(), 'hands', '{}'::jsonb, 'totals', '{}'::jsonb,
    'added', coalesce((select jsonb_object_agg(user_id::text, round_pts) from least_count.room_players where room_id = p_room and dropped), '{}'::jsonb),
    'winners', '[]'::jsonb, 'tied', '[]'::jsonb,
    'dropped', coalesce((select jsonb_agg(user_id) from least_count.room_players where room_id = p_room and dropped), '[]'::jsonb));
  for v_player in select user_id, cards, least_count.hand_total(cards, v_room.joker) as total from least_count.hands where room_id = p_room loop
    if v_mine < v_low then v_points := case when v_player.user_id = auth.uid() then 0 else v_player.total end;
    elsif v_mine = v_low then v_points := case when v_player.user_id = auth.uid() or v_player.total = v_low then v_room.tie_value else v_player.total end;
    else v_points := case when v_player.user_id = auth.uid() then v_room.full_count when v_player.total = v_low then 0 else v_player.total end;
    end if;
    update least_count.scores set score = score + v_points where room_id = p_room and user_id = v_player.user_id;
    v_result := jsonb_set(v_result, array['hands', v_player.user_id::text], v_player.cards);
    v_result := jsonb_set(v_result, array['totals', v_player.user_id::text], to_jsonb(v_player.total));
    v_result := jsonb_set(v_result, array['added', v_player.user_id::text], to_jsonb(v_points));
    if v_mine = v_low and (v_player.user_id = auth.uid() or v_player.total = v_low) then
      v_result := jsonb_set(v_result, '{tied}', (v_result->'tied') || to_jsonb(v_player.user_id));
    elsif v_mine <> v_low and v_points = 0 then
      v_result := jsonb_set(v_result, '{winners}', (v_result->'winners') || to_jsonb(v_player.user_id));
    end if;
  end loop;
  perform least_count.finish_round(p_room, v_result);
end
$$;

create function least_count.drop_game(p_room uuid)
returns void language plpgsql security definer
set search_path = least_count, pg_temp
as $$
declare v_room least_count.rooms%rowtype; v_player least_count.room_players%rowtype; v_penalty integer; v_next uuid; v_remaining integer; v_sole uuid; v_hand jsonb; v_result jsonb;
begin
  perform least_count.assert_active_user();
  select * into v_room from least_count.rooms where id = p_room for update;
  if v_room.status <> 'playing' or v_room.turn is distinct from auth.uid() then raise exception 'You can only drop on your turn'; end if;
  select * into v_player from least_count.room_players where room_id = p_room and user_id = auth.uid() for update;
  if not found or v_player.out or v_player.dropped then raise exception 'You are not an active player in this room'; end if;
  v_penalty := case when v_player.has_played then v_room.middle_drop else v_room.open_drop end;
  update least_count.scores set score = score + v_penalty where room_id = p_room and user_id = auth.uid();
  update least_count.room_players set dropped = true, card_count = 0, round_pts = v_penalty where room_id = p_room and user_id = auth.uid();
  delete from least_count.hands where room_id = p_room and user_id = auth.uid();
  select count(*) into v_remaining from least_count.room_players where room_id = p_room and not out and not dropped;
  if v_remaining = 1 then
    select user_id into v_sole from least_count.room_players where room_id = p_room and not out and not dropped;
    select cards into v_hand from least_count.hands where room_id = p_room and user_id = v_sole;
    v_result := jsonb_build_object('caller', null, 'hands', jsonb_build_object(v_sole::text, v_hand),
      'totals', jsonb_build_object(v_sole::text, least_count.hand_total(v_hand, v_room.joker)),
      'added', coalesce((select jsonb_object_agg(user_id::text, round_pts) from least_count.room_players where room_id = p_room and dropped), '{}'::jsonb) || jsonb_build_object(v_sole::text, 0),
      'winners', jsonb_build_array(v_sole), 'tied', '[]'::jsonb,
      'dropped', coalesce((select jsonb_agg(user_id) from least_count.room_players where room_id = p_room and dropped), '[]'::jsonb));
    perform least_count.finish_round(p_room, v_result);
  else
    select user_id into v_next from least_count.room_players where room_id = p_room and not out and not dropped
      order by (seat <= v_player.seat), seat limit 1;
    update least_count.rooms set turn = v_next where id = p_room;
  end if;
end
$$;

create function least_count.room_snapshot(p_room uuid)
returns jsonb language plpgsql stable security definer
set search_path = least_count, pg_temp
as $$
declare v_room least_count.rooms%rowtype; v_hand jsonb;
begin
  perform least_count.assert_active_user();
  select * into v_room from least_count.rooms where id = p_room;
  if not found then return null; end if;
  if not least_count.is_member(p_room) then raise exception 'Room access denied'; end if;
  select cards into v_hand from least_count.hands where room_id = p_room and user_id = auth.uid();
  return jsonb_build_object(
    'room', to_jsonb(v_room),
    'players', coalesce((select jsonb_agg(to_jsonb(p) order by p.seat) from least_count.room_players p where p.room_id = p_room), '[]'::jsonb),
    'hand', coalesce(v_hand, '[]'::jsonb),
    'scores', coalesce((select jsonb_object_agg(user_id::text, score) from least_count.scores where room_id = p_room), '{}'::jsonb)
  );
end
$$;

create function least_count.lobby_snapshot()
returns jsonb language plpgsql stable security definer
set search_path = least_count, pg_temp
as $$
declare v_user uuid := least_count.assert_active_user();
begin
  return jsonb_build_object(
    'profile', (select to_jsonb(p) from least_count.profiles p where p.id = v_user),
    'leaderboard', coalesce((
      select jsonb_agg(to_jsonb(board))
      from (
        select username, wins, games from least_count.profiles order by wins desc, games asc limit 10
      ) as board
    ), '[]'::jsonb)
  );
end
$$;

create function least_count.side_menu_snapshot()
returns jsonb language plpgsql stable security definer
set search_path = least_count, pg_temp
as $$
declare v_user uuid := least_count.assert_active_user();
begin
  return jsonb_build_object(
    'profile', (select to_jsonb(p) from least_count.profiles p where p.id = v_user),
    'ledger', coalesce((
      select jsonb_agg(to_jsonb(l) order by l.id desc)
      from (select id, delta, reason, room_code, created_at from least_count.coin_ledger where user_id = v_user order by id desc limit 40) l
    ), '[]'::jsonb),
    'leaderboard', coalesce((
      select jsonb_agg(to_jsonb(board))
      from (select username, coins, game_wins from least_count.profiles order by coins desc, game_wins desc limit 8) board
    ), '[]'::jsonb)
  );
end
$$;

create function least_count.admin_list_users(p_limit integer default 100, p_offset integer default 0)
returns table (id uuid, username text, email text, coins integer, games integer, wins integer, games_played integer, game_wins integer, is_disabled boolean)
language plpgsql security definer
set search_path = least_count, auth, pg_temp
as $$
begin
  if not least_count.is_admin() then raise exception 'Admin access required'; end if;
  return query
    select p.id, p.username, u.email, p.coins, p.games, p.wins, p.games_played, p.game_wins, p.is_disabled
    from least_count.profiles p left join auth.users u on u.id = p.id
    order by p.username limit greatest(1, least(p_limit, 100)) offset greatest(p_offset, 0);
end
$$;

create function least_count.admin_set_user_disabled(p_user_id uuid, p_disabled boolean)
returns void language plpgsql security definer
set search_path = least_count, pg_temp
as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Service role required'; end if;
  perform r.id
  from least_count.rooms r
  join least_count.room_players rp on rp.room_id = r.id
  where rp.user_id = p_user_id
  order by r.id
  for update of r;
  perform 1 from least_count.profiles where id = p_user_id for update;
  if not found then raise exception 'User profile not found'; end if;
  if p_disabled and exists (
    select 1
    from least_count.room_players rp
    join least_count.rooms r on r.id = rp.room_id
    where rp.user_id = p_user_id and r.status not in ('ended')
  ) then raise exception 'A user cannot be disabled while they are in a lobby or active game'; end if;
  if p_disabled then
    update least_count.rooms r
    set host = (
      select rp.user_id from least_count.room_players rp
      join least_count.profiles p on p.id = rp.user_id
      where rp.room_id = r.id and rp.user_id <> p_user_id and not p.is_disabled
      order by rp.seat limit 1
    )
    where r.host = p_user_id and r.status = 'ended'
      and exists (
        select 1 from least_count.room_players rp
        join least_count.profiles p on p.id = rp.user_id
        where rp.room_id = r.id and rp.user_id <> p_user_id and not p.is_disabled
      );
    delete from least_count.hands h
    using least_count.rooms r
    where h.room_id = r.id and h.user_id = p_user_id and r.status = 'ended';
    delete from least_count.scores s
    using least_count.rooms r
    where s.room_id = r.id and s.user_id = p_user_id and r.status = 'ended';
    delete from least_count.room_players rp
    using least_count.rooms r
    where rp.room_id = r.id and rp.user_id = p_user_id and r.status = 'ended';
  end if;
  update least_count.profiles set is_disabled = p_disabled where id = p_user_id;
end
$$;

revoke all on all functions in schema least_count from public, anon;
grant execute on function least_count.is_admin(), least_count.is_member(uuid),
  least_count.create_room(integer,integer,integer,integer,integer,integer,text), least_count.join_room(text),
  least_count.leave_room(uuid), least_count.start_game(uuid), least_count.play_turn(uuid,integer[],text),
  least_count.show_hand(uuid), least_count.drop_game(uuid), least_count.room_snapshot(uuid),
  least_count.lobby_snapshot(), least_count.side_menu_snapshot(), least_count.admin_list_users(integer,integer) to authenticated;
grant execute on function least_count.admin_set_user_disabled(uuid, boolean) to service_role;

grant select on least_count.profiles, least_count.rooms, least_count.room_players, least_count.hands,
  least_count.scores, least_count.coin_ledger, least_count.admin_users, least_count.room_secrets to authenticated;
revoke insert, update on least_count.profiles from authenticated;
grant update (username, coins, games, wins, games_played, game_wins) on least_count.profiles to authenticated;
grant insert, update, delete on least_count.rooms, least_count.room_players,
  least_count.hands, least_count.room_secrets, least_count.scores, least_count.coin_ledger to authenticated;
grant usage, select on sequence least_count.coin_ledger_id_seq to authenticated;
grant all on all tables in schema least_count to service_role;
grant all on all sequences in schema least_count to service_role;

create policy admin_profiles_read on least_count.profiles for select to authenticated
  using (least_count.is_admin());
create policy admin_profiles_insert on least_count.profiles for insert to authenticated
  with check (least_count.is_admin());
create policy admin_profiles_update on least_count.profiles for update to authenticated
  using (least_count.is_admin()) with check (least_count.is_admin());
create policy admin_rooms_all on least_count.rooms for all to authenticated
  using (least_count.is_admin()) with check (least_count.is_admin());
create policy admin_players_all on least_count.room_players for all to authenticated
  using (least_count.is_admin()) with check (least_count.is_admin());
create policy admin_hands_all on least_count.hands for all to authenticated
  using (least_count.is_admin()) with check (least_count.is_admin());
create policy admin_secrets_all on least_count.room_secrets for all to authenticated
  using (least_count.is_admin()) with check (least_count.is_admin());
create policy admin_scores_all on least_count.scores for all to authenticated
  using (least_count.is_admin()) with check (least_count.is_admin());
create policy admin_ledger_all on least_count.coin_ledger for all to authenticated
  using (least_count.is_admin()) with check (least_count.is_admin());

do $$
begin
  alter publication supabase_realtime add table least_count.rooms, least_count.room_players, least_count.hands, least_count.scores;
exception when duplicate_object then null;
end
$$;

notify pgrst, 'reload schema';
