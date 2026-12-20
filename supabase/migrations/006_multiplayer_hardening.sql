begin;

create or replace function least_count.join_room(p_code text)
returns uuid language plpgsql security definer
set search_path = least_count, pg_temp
as $$
declare
  v_user uuid := least_count.assert_active_user();
  v_room least_count.rooms%rowtype;
  v_name text;
  v_balance integer;
  v_seat integer;
begin
  select * into v_room
  from least_count.rooms
  where code = upper(trim(p_code))
  for update;
  if not found then raise exception 'Room not found'; end if;
  if exists (
    select 1 from least_count.room_players
    where room_id = v_room.id and user_id = v_user
  ) then return v_room.id; end if;
  if v_room.status not in ('lobby', 'ended') then raise exception 'Game already started'; end if;

  select seat into v_seat
  from generate_series(0, 5) as seats(seat)
  where not exists (
    select 1 from least_count.room_players rp
    where rp.room_id = v_room.id and rp.seat = seats.seat
  )
  order by seat limit 1;
  if v_seat is null then raise exception 'Room is full'; end if;

  select username, coins into v_name, v_balance
  from least_count.profiles where id = v_user;
  if v_balance < v_room.bet then raise exception 'Insufficient coins for this room bet'; end if;
  if v_room.status = 'ended' and exists (
    select 1 from least_count.profiles
    where id = v_room.host and is_disabled
  ) then
    update least_count.rooms set host = v_user where id = v_room.id;
  end if;
  insert into least_count.room_players(room_id, user_id, name, seat)
  values(v_room.id, v_user, v_name, v_seat);
  insert into least_count.scores(room_id, user_id)
  values(v_room.id, v_user) on conflict do nothing;
  return v_room.id;
end
$$;

create or replace function least_count.finish_round(p_room uuid, p_result jsonb)
returns void language plpgsql security definer
set search_path = least_count, pg_temp
as $$
declare
  v_room least_count.rooms%rowtype;
  v_eliminated jsonb;
  v_active integer;
begin
  select * into v_room from least_count.rooms where id = p_room for update;
  perform p.id
  from least_count.profiles p
  join least_count.room_players rp on rp.user_id = p.id
  where rp.room_id = p_room and rp.in_round
  order by p.id
  for update of p;

  with eliminated as (
    update least_count.room_players rp set out = true
    from least_count.scores s
    where rp.room_id = p_room
      and s.room_id = p_room
      and s.user_id = rp.user_id
      and s.score >= v_room.game_score
      and not rp.out
    returning rp.user_id
  )
  select coalesce(jsonb_agg(user_id), '[]'::jsonb)
  into v_eliminated from eliminated;

  p_result := p_result || jsonb_build_object('eliminated', v_eliminated);
  update least_count.profiles set games = games + 1
  where id in (
    select user_id from least_count.room_players
    where room_id = p_room and in_round
  );
  update least_count.profiles set wins = wins + 1
  where id in (
    select (value #>> '{}')::uuid
    from jsonb_array_elements(p_result->'winners') as winners(value)
  );

  select count(*) into v_active
  from least_count.room_players where room_id = p_room and not out;
  if v_active >= 2 then
    update least_count.rooms
    set status = 'finished', turn = null, result = p_result
    where id = p_room;
  else
    perform least_count.settle_game(p_room, p_result);
  end if;
end
$$;

create or replace function least_count.start_game(p_room uuid)
returns void language plpgsql security definer
set search_path = least_count, pg_temp
as $$
declare
  v_room least_count.rooms%rowtype;
  v_deck jsonb;
  v_player record;
  v_count integer;
  v_index integer := 0;
  v_new boolean;
  v_round integer;
  v_previous integer;
  v_seat integer;
  v_first uuid;
  v_joker text;
  v_pot integer;
begin
  perform least_count.assert_active_user();
  select * into v_room from least_count.rooms where id = p_room for update;
  if v_room.id is null
    or v_room.host is distinct from auth.uid()
    or v_room.status not in ('lobby', 'finished', 'ended') then
    raise exception 'Only the host can start';
  end if;

  v_new := v_room.status in ('lobby', 'ended');
  v_pot := v_room.pot;
  v_round := v_room.round;
  v_previous := v_room.starter_seat;
  if v_new then
    v_round := 0;
    v_previous := -1;
    update least_count.room_players set out = false where room_id = p_room;
  end if;

  perform p.id
  from least_count.profiles p
  join least_count.room_players rp on rp.user_id = p.id
  where rp.room_id = p_room and not rp.out
  order by p.id
  for update of p;
  if exists (
    select 1
    from least_count.room_players rp
    join least_count.profiles p on p.id = rp.user_id
    where rp.room_id = p_room and not rp.out and p.is_disabled
  ) then
    raise exception 'Remove disabled players before starting a new round';
  end if;

  if v_new then
    update least_count.scores set score = 0 where room_id = p_room;
    select count(*) into v_count
    from least_count.room_players where room_id = p_room;
    if v_count < 2 then raise exception 'Need at least 2 players'; end if;
    if v_room.bet > 0 then
      if exists (
        select 1
        from least_count.room_players rp
        join least_count.profiles p on p.id = rp.user_id
        where rp.room_id = p_room and p.coins < v_room.bet
      ) then
        raise exception 'A player does not have enough coins for the bet';
      end if;
      update least_count.profiles
      set coins = coins - v_room.bet
      where id in (
        select user_id from least_count.room_players where room_id = p_room
      );
      insert into least_count.coin_ledger(user_id, room_id, room_code, delta, reason)
      select user_id, p_room, v_room.code, -v_room.bet, 'stake'
      from least_count.room_players where room_id = p_room;
    end if;
    v_pot := v_room.bet * v_count;
  end if;

  select count(*) into v_count
  from least_count.room_players where room_id = p_room and not out;
  if v_count < 2 then raise exception 'Need at least 2 active players'; end if;
  select seat into v_seat
  from least_count.room_players
  where room_id = p_room and not out and seat > v_previous
  order by seat limit 1;
  if v_seat is null then
    select min(seat) into v_seat
    from least_count.room_players where room_id = p_room and not out;
  end if;
  select user_id into v_first
  from least_count.room_players where room_id = p_room and seat = v_seat;

  v_deck := least_count.new_deck();
  v_joker := (array['A','2','3','4','5','6','7','8','9','10','J','Q','K'])
    [1 + floor(random() * 13)::integer];
  delete from least_count.hands where room_id = p_room;
  for v_player in
    select user_id from least_count.room_players
    where room_id = p_room and not out order by seat
  loop
    insert into least_count.hands(room_id, user_id, cards)
    values(p_room, v_player.user_id, least_count.slice_json(v_deck, v_index * 7, 7));
    insert into least_count.scores(room_id, user_id)
    values(p_room, v_player.user_id) on conflict do nothing;
    v_index := v_index + 1;
  end loop;

  update least_count.room_players
  set card_count = case when out then 0 else 7 end,
      has_played = false, dropped = false, round_pts = 0, in_round = not out
  where room_id = p_room;
  insert into least_count.room_secrets(room_id, deck)
  values(p_room, least_count.slice_json(v_deck, v_count * 7 + 1, 200))
  on conflict(room_id) do update set deck = excluded.deck;
  update least_count.rooms
  set status = 'playing', turn = v_first, round = v_round + 1, result = null,
      joker = v_joker, starter_seat = v_seat, pot = v_pot,
      pile = least_count.slice_json(v_deck, v_count * 7, 1),
      deck_count = jsonb_array_length(least_count.slice_json(v_deck, v_count * 7 + 1, 200))
  where id = p_room;
end
$$;

create or replace function least_count.play_turn(p_room uuid, p_idx integer[], p_source text)
returns void language plpgsql security definer
set search_path = least_count, pg_temp
as $$
declare
  v_room least_count.rooms%rowtype;
  v_hand jsonb;
  v_deck jsonb;
  v_keep jsonb := '[]';
  v_discards jsonb := '[]';
  i integer;
  v_drawn jsonb;
  v_next uuid;
  v_seat integer;
begin
  perform least_count.assert_active_user();
  select * into v_room from least_count.rooms where id = p_room for update;
  if v_room.status <> 'playing' or v_room.turn is distinct from auth.uid() then
    raise exception 'Not your turn';
  end if;
  if p_source is null or p_source not in ('deck', 'pile', 'none')
    or coalesce(cardinality(p_idx), 0) = 0 then
    raise exception 'Invalid play';
  end if;
  if not exists (
    select 1 from least_count.room_players
    where room_id = p_room and user_id = auth.uid() and not out and not dropped
  ) then
    raise exception 'You are not an active player in this room';
  end if;
  select cards into v_hand from least_count.hands
  where room_id = p_room and user_id = auth.uid() for update;
  select deck into v_deck from least_count.room_secrets
  where room_id = p_room for update;
  if v_hand is null then raise exception 'Player hand not found'; end if;

  for i in 0..jsonb_array_length(v_hand) - 1 loop
    if i = any(p_idx) then
      v_discards := v_discards || (v_hand->i);
    else
      v_keep := v_keep || (v_hand->i);
    end if;
  end loop;
  if jsonb_array_length(v_discards) <> cardinality(p_idx)
    or (
      select count(distinct least_count.card_rank(value #>> '{}'))
      from jsonb_array_elements(v_discards) as cards(value)
    ) <> 1 then
    raise exception 'Discard cards of one rank only';
  end if;

  if p_source = 'none' then
    if jsonb_array_length(v_room.pile) = 0
      or least_count.card_rank(v_room.pile->>(jsonb_array_length(v_room.pile) - 1))
        <> least_count.card_rank(v_discards->>0) then
      raise exception 'To skip drawing, discard a rank matching the top card';
    end if;
  elsif p_source = 'pile' then
    if jsonb_array_length(v_room.pile) = 0 then raise exception 'Pile is empty'; end if;
    v_drawn := v_room.pile->(jsonb_array_length(v_room.pile) - 1);
    v_room.pile := v_room.pile - (jsonb_array_length(v_room.pile) - 1);
  else
    if v_deck is null then raise exception 'Room deck is missing'; end if;
    if jsonb_array_length(v_deck) = 0 then
      if jsonb_array_length(v_room.pile) < 2 then raise exception 'No cards left to draw'; end if;
      v_deck := (
        select jsonb_agg(value order by random())
        from jsonb_array_elements(v_room.pile - (jsonb_array_length(v_room.pile) - 1)) as cards(value)
      );
      v_room.pile := jsonb_build_array(v_room.pile->(jsonb_array_length(v_room.pile) - 1));
    end if;
    v_drawn := v_deck->0;
    v_deck := least_count.slice_json(v_deck, 1, 500);
  end if;

  if v_drawn is not null then v_keep := v_keep || v_drawn; end if;
  v_room.pile := v_room.pile || v_discards;
  select seat into v_seat
  from least_count.room_players where room_id = p_room and user_id = auth.uid();
  select user_id into v_next
  from least_count.room_players
  where room_id = p_room and not out and not dropped
  order by (seat <= v_seat), seat limit 1;
  update least_count.hands set cards = v_keep
  where room_id = p_room and user_id = auth.uid();
  update least_count.room_secrets set deck = v_deck where room_id = p_room;
  update least_count.room_players
  set card_count = jsonb_array_length(v_keep), has_played = true
  where room_id = p_room and user_id = auth.uid();
  update least_count.rooms
  set pile = v_room.pile, deck_count = jsonb_array_length(v_deck), turn = v_next
  where id = p_room;
end
$$;

create or replace function least_count.admin_set_user_disabled(p_user_id uuid, p_disabled boolean)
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
    where rp.user_id = p_user_id and r.status <> 'ended'
  ) then
    raise exception 'A user cannot be disabled while they are in a lobby or active game';
  end if;
  if p_disabled then
    update least_count.rooms r
    set host = (
      select rp.user_id
      from least_count.room_players rp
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

revoke all on function least_count.admin_set_user_disabled(uuid, boolean)
  from public, anon, authenticated;
grant execute on function least_count.admin_set_user_disabled(uuid, boolean)
  to service_role;

revoke insert, update on table least_count.profiles from authenticated;
revoke update (id, username, coins, games, wins, games_played, game_wins, is_disabled)
  on table least_count.profiles from authenticated;
grant update (username, coins, games, wins, games_played, game_wins)
  on table least_count.profiles to authenticated;

drop policy if exists admin_profiles_all on least_count.profiles;
drop policy if exists admin_profiles_read on least_count.profiles;
drop policy if exists admin_profiles_insert on least_count.profiles;
drop policy if exists admin_profiles_update on least_count.profiles;
create policy admin_profiles_read on least_count.profiles for select to authenticated
  using (least_count.is_admin());
create policy admin_profiles_insert on least_count.profiles for insert to authenticated
  with check (least_count.is_admin());
create policy admin_profiles_update on least_count.profiles for update to authenticated
  using (least_count.is_admin()) with check (least_count.is_admin());

notify pgrst, 'reload schema';
commit;
