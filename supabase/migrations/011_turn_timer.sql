begin;

alter table least_count.rooms
  add column if not exists turn_seconds integer not null default 60,
  add column if not exists turn_started_at timestamptz;

alter table least_count.rooms
  drop constraint if exists rooms_turn_seconds_check;
alter table least_count.rooms
  add constraint rooms_turn_seconds_check check (turn_seconds between 10 and 60);

create or replace function least_count.track_turn_started_at()
returns trigger
language plpgsql
set search_path = least_count, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'playing' then
      new.turn_started_at := clock_timestamp();
    else
      new.turn_started_at := null;
    end if;
    return new;
  end if;

  if new.status <> 'playing' then
    new.turn_started_at := null;
  elsif old.status is distinct from 'playing' or new.turn is distinct from old.turn then
    new.turn_started_at := clock_timestamp();
  end if;
  return new;
end
$$;

drop trigger if exists track_turn_started_at on least_count.rooms;
create trigger track_turn_started_at
before insert or update on least_count.rooms
for each row execute function least_count.track_turn_started_at();

drop function if exists least_count.create_room(integer, integer, integer, integer, integer, integer, text, integer);
drop function if exists least_count.create_room(integer, integer, integer, integer, integer, integer, text);

create function least_count.create_room(
  p_game_score integer default 200,
  p_full_count integer default 80,
  p_open_drop integer default 20,
  p_middle_drop integer default 40,
  p_tie_value integer default 1,
  p_bet integer default 0,
  p_theme text default 'classic',
  p_show_limit integer default 10,
  p_turn_seconds integer default 60
) returns uuid
language plpgsql
security definer
set search_path = least_count, pg_temp
as $$
declare
  v_user uuid := least_count.assert_active_user();
  v_name text;
  v_balance integer;
  v_id uuid;
  v_code text;
begin
  select username, coins into v_name, v_balance
  from least_count.profiles where id = v_user;
  if p_game_score not between 50 and 1000 then raise exception 'Game score must be between 50 and 1000'; end if;
  if p_full_count not between 0 and p_game_score
    or p_open_drop not between 0 and p_game_score
    or p_middle_drop not between 0 and p_game_score then
    raise exception 'Penalties must be between 0 and the game score';
  end if;
  if p_tie_value not between 0 and p_game_score then raise exception 'Tie value must be between 0 and the game score'; end if;
  if p_bet < 0 or p_bet > v_balance then raise exception 'Invalid bet or insufficient coins'; end if;
  if coalesce(length(trim(p_theme)), 0) not between 1 and 30 then raise exception 'Invalid theme'; end if;
  if p_show_limit not between 7 and 10 then raise exception 'Show value must be between 7 and 10'; end if;
  if p_turn_seconds not between 10 and 60 then raise exception 'Turn timer must be between 10 and 60 seconds'; end if;

  loop
    v_code := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 5));
    exit when not exists (select 1 from least_count.rooms where code = v_code);
  end loop;

  insert into least_count.rooms(
    code, host, game_score, full_count, open_drop, middle_drop, tie_value, bet, theme, show_limit, turn_seconds
  ) values (
    v_code, v_user, p_game_score, p_full_count, p_open_drop, p_middle_drop, p_tie_value, p_bet, p_theme, p_show_limit, p_turn_seconds
  ) returning id into v_id;

  insert into least_count.room_players(room_id, user_id, name, seat)
  values(v_id, v_user, v_name, 0);
  insert into least_count.scores(room_id, user_id)
  values(v_id, v_user);
  return v_id;
end
$$;

revoke all on function least_count.create_room(integer, integer, integer, integer, integer, integer, text, integer, integer)
  from public, anon;
grant execute on function least_count.create_room(integer, integer, integer, integer, integer, integer, text, integer, integer)
  to authenticated;

create or replace function least_count.timeout_turn(p_room uuid)
returns boolean
language plpgsql
security definer
set search_path = least_count, pg_temp
as $$
declare
  v_user uuid := least_count.assert_active_user();
  v_room least_count.rooms%rowtype;
  v_hand jsonb;
  v_deck jsonb;
  v_pile jsonb;
  v_drawn jsonb;
  v_seat integer;
  v_next uuid;
begin
  if not least_count.is_member(p_room) then
    raise exception 'You are not a member of this room';
  end if;

  select * into v_room
  from least_count.rooms
  where id = p_room
  for update;
  if not found or v_room.status <> 'playing' or v_room.turn is null then
    return false;
  end if;
  if v_room.turn_started_at is null
    or clock_timestamp() < v_room.turn_started_at + make_interval(secs => v_room.turn_seconds) then
    return false;
  end if;

  select cards into v_hand
  from least_count.hands
  where room_id = p_room and user_id = v_room.turn
  for update;
  if not found or v_hand is null then raise exception 'Current player hand not found'; end if;

  select deck into v_deck
  from least_count.room_secrets
  where room_id = p_room
  for update;
  if not found or v_deck is null then raise exception 'Room deck is missing'; end if;
  v_pile := v_room.pile;

  if jsonb_array_length(v_deck) = 0 and jsonb_array_length(v_pile) > 1 then
    v_deck := (
      select jsonb_agg(value order by random())
      from jsonb_array_elements(v_pile - (jsonb_array_length(v_pile) - 1)) as cards(value)
    );
    v_pile := jsonb_build_array(v_pile->(jsonb_array_length(v_pile) - 1));
  end if;

  if jsonb_array_length(v_deck) > 0 then
    v_drawn := v_deck->0;
    v_deck := least_count.slice_json(v_deck, 1, 500);
    v_hand := v_hand || v_drawn;
  end if;

  select seat into v_seat
  from least_count.room_players
  where room_id = p_room and user_id = v_room.turn;
  select user_id into v_next
  from least_count.room_players
  where room_id = p_room and not out and not dropped
  order by (seat <= v_seat), seat
  limit 1;
  if v_next is null then raise exception 'No active player can take the next turn'; end if;

  update least_count.hands
  set cards = v_hand
  where room_id = p_room and user_id = v_room.turn;
  update least_count.room_players
  set card_count = jsonb_array_length(v_hand)
  where room_id = p_room and user_id = v_room.turn;
  update least_count.room_secrets
  set deck = v_deck
  where room_id = p_room;
  update least_count.rooms
  set pile = v_pile,
      deck_count = jsonb_array_length(v_deck),
      turn = v_next,
      turn_started_at = clock_timestamp()
  where id = p_room;

  return true;
end
$$;

revoke all on function least_count.timeout_turn(uuid) from public, anon;
grant execute on function least_count.timeout_turn(uuid) to authenticated;

update least_count.rooms
set turn_started_at = clock_timestamp()
where status = 'playing' and turn_started_at is null;

notify pgrst, 'reload schema';
commit;
