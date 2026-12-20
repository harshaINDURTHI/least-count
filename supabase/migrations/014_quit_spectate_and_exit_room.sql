begin;

alter table least_count.room_players
  add column if not exists leave_after_round boolean not null default false;

create or replace function least_count.set_next_round_choice(p_room uuid, p_choice text)
returns void
language plpgsql
security definer
set search_path = least_count, pg_temp
as $$
declare
  v_user uuid := least_count.assert_active_user();
  v_room least_count.rooms%rowtype;
  v_active integer;
begin
  if p_choice is null or p_choice not in ('continue', 'quit') then
    raise exception 'Choose Continue or Quit';
  end if;

  select * into v_room
  from least_count.rooms
  where id = p_room
  for update;
  if not found or v_room.status not in ('finished', 'ended') then
    raise exception 'Choices are only available between rounds';
  end if;
  if not exists (
    select 1 from least_count.room_players
    where room_id = p_room and user_id = v_user
  ) then
    raise exception 'You are not a member of this room';
  end if;

  if p_choice = 'continue' then
    update least_count.room_players
    set out = case when v_room.status = 'ended' then false else out end,
        next_round_ready = true
    where room_id = p_room and user_id = v_user;
  else
    update least_count.room_players
    set out = true, next_round_ready = true
    where room_id = p_room and user_id = v_user;
    delete from least_count.hands
    where room_id = p_room and user_id = v_user;
    if v_room.status = 'finished' then
      select count(*) into v_active
      from least_count.room_players
      where room_id = p_room and not out;
      if v_active < 2 then
        perform least_count.settle_game(p_room, v_room.result);
      end if;
    end if;
  end if;
end
$$;

create or replace function least_count.enforce_round_readiness()
returns trigger
language plpgsql
security definer
set search_path = least_count, pg_temp
as $$
begin
  if old.status = 'finished'
    and new.status = 'playing'
    and exists (
      select 1 from least_count.room_players
      where room_id = new.id and not out and not next_round_ready
    ) then
    raise exception 'Every active player must choose Continue or Quit before the host can deal';
  end if;

  if old.status = 'ended'
    and new.status = 'playing'
    and exists (
      select 1 from least_count.room_players
      where room_id = new.id and not next_round_ready
    ) then
    raise exception 'Every player must choose whether to join the new game or spectate';
  end if;

  if old.status in ('lobby', 'finished', 'ended') and new.status = 'playing' then
    update least_count.room_players
    set next_round_ready = false
    where room_id = new.id;
  end if;

  return new;
end
$$;

create or replace function least_count.start_game(p_room uuid)
returns void
language plpgsql
security definer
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
    from least_count.room_players
    where room_id = p_room and not out;
    if v_count < 2 then raise exception 'Need at least 2 players who chose to play'; end if;
    if v_room.bet > 0 then
      if exists (
        select 1
        from least_count.room_players rp
        join least_count.profiles p on p.id = rp.user_id
        where rp.room_id = p_room and not rp.out and p.coins < v_room.bet
      ) then
        raise exception 'A player does not have enough coins for this room bet';
      end if;
      update least_count.profiles
      set coins = coins - v_room.bet
      where id in (
        select user_id from least_count.room_players
        where room_id = p_room and not out
      );
      insert into least_count.coin_ledger(user_id, room_id, room_code, delta, reason)
      select user_id, p_room, v_room.code, -v_room.bet, 'stake'
      from least_count.room_players
      where room_id = p_room and not out;
    end if;
    v_pot := v_room.bet * v_count;
  end if;

  select count(*) into v_count
  from least_count.room_players
  where room_id = p_room and not out;
  if v_count < 2 then raise exception 'Need at least 2 active players'; end if;
  select seat into v_seat
  from least_count.room_players
  where room_id = p_room and not out and seat > v_previous
  order by seat
  limit 1;
  if v_seat is null then
    select min(seat) into v_seat
    from least_count.room_players
    where room_id = p_room and not out;
  end if;
  select user_id into v_first
  from least_count.room_players
  where room_id = p_room and seat = v_seat;

  v_deck := least_count.new_deck();
  v_joker := (array['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'])
    [1 + floor(random() * 13)::integer];
  delete from least_count.hands where room_id = p_room;
  for v_player in
    select user_id from least_count.room_players
    where room_id = p_room and not out
    order by seat
  loop
    insert into least_count.hands(room_id, user_id, cards)
    values(p_room, v_player.user_id, least_count.slice_json(v_deck, v_index * 7, 7));
    insert into least_count.scores(room_id, user_id)
    values(p_room, v_player.user_id)
    on conflict do nothing;
    v_index := v_index + 1;
  end loop;

  update least_count.room_players
  set card_count = case when out then 0 else 7 end,
      has_played = false,
      dropped = false,
      round_pts = 0,
      in_round = not out
  where room_id = p_room;
  insert into least_count.room_secrets(room_id, deck)
  values(p_room, least_count.slice_json(v_deck, v_count * 7 + 1, 200))
  on conflict(room_id) do update set deck = excluded.deck;
  update least_count.rooms
  set status = 'playing',
      turn = v_first,
      round = v_round + 1,
      result = null,
      joker = v_joker,
      starter_seat = v_seat,
      pot = v_pot,
      pile = least_count.slice_json(v_deck, v_count * 7, 1),
      deck_count = jsonb_array_length(least_count.slice_json(v_deck, v_count * 7 + 1, 200))
  where id = p_room;
end
$$;

create or replace function least_count.settle_game(p_room uuid, p_result jsonb)
returns void
language plpgsql
security definer
set search_path = least_count, pg_temp
as $$
declare
  v_room least_count.rooms%rowtype;
  v_winners uuid[];
  v_share integer := 0;
  v_remainder integer := 0;
  v_min integer;
  i integer;
begin
  select * into v_room from least_count.rooms where id = p_room for update;
  select array_agg(user_id order by seat) into v_winners
  from least_count.room_players
  where room_id = p_room and not out;
  if v_winners is null then
    select min(score) into v_min
    from least_count.scores
    where room_id = p_room;
    select array_agg(user_id order by user_id) into v_winners
    from least_count.scores
    where room_id = p_room and score = v_min;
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
      update least_count.profiles
      set coins = coins + v_share + case when i = 1 then v_remainder else 0 end
      where id = v_winners[i];
      insert into least_count.coin_ledger(user_id, room_id, room_code, delta, reason)
      values(v_winners[i], p_room, v_room.code, v_share + case when i = 1 then v_remainder else 0 end, 'win');
    end loop;
  end if;

  update least_count.profiles
  set games_played = games_played + 1
  where id in (
    select user_id from least_count.room_players
    where room_id = p_room and in_round
  );
  update least_count.profiles
  set game_wins = game_wins + 1
  where id = any(v_winners);
  update least_count.rooms
  set status = 'ended',
      turn = null,
      result = p_result || jsonb_build_object(
        'game_over', true,
        'game_winners', to_jsonb(v_winners),
        'pot', v_room.pot,
        'share', v_share
      )
  where id = p_room;
end
$$;

create or replace function least_count.exit_room(p_room uuid)
returns void
language plpgsql
security definer
set search_path = least_count, pg_temp
as $$
declare
  v_user uuid := least_count.assert_active_user();
  v_room least_count.rooms%rowtype;
  v_player least_count.room_players%rowtype;
  v_new_host uuid;
  v_remaining integer;
  v_next uuid;
  v_sole uuid;
  v_hand jsonb;
  v_result jsonb;
begin
  select * into v_room
  from least_count.rooms
  where id = p_room
  for update;
  if not found then raise exception 'Room not found'; end if;

  select * into v_player
  from least_count.room_players
  where room_id = p_room and user_id = v_user
  for update;
  if not found then raise exception 'You are not a member of this room'; end if;

  if v_room.status = 'playing' then
    update least_count.room_players
    set leave_after_round = true,
        out = true,
        dropped = true,
        card_count = 0,
        round_pts = 0,
        next_round_ready = false
    where room_id = p_room and user_id = v_user;
    delete from least_count.hands
    where room_id = p_room and user_id = v_user;

    if v_room.host = v_user then
      select user_id into v_new_host
      from least_count.room_players
      where room_id = p_room and user_id <> v_user
      order by seat
      limit 1;
      if v_new_host is not null then
        update least_count.rooms set host = v_new_host where id = p_room;
      end if;
    end if;

    select count(*) into v_remaining
    from least_count.room_players
    where room_id = p_room and not out and not dropped;
    if v_remaining <= 1 then
      if v_remaining = 1 then
        select user_id into v_sole
        from least_count.room_players
        where room_id = p_room and not out and not dropped;
        select cards into v_hand
        from least_count.hands
        where room_id = p_room and user_id = v_sole;
        v_result := jsonb_build_object(
          'caller', null,
          'hands', jsonb_build_object(v_sole::text, coalesce(v_hand, '[]'::jsonb)),
          'totals', jsonb_build_object(v_sole::text, least_count.hand_total(coalesce(v_hand, '[]'::jsonb), v_room.joker)),
          'added', coalesce((
            select jsonb_object_agg(user_id::text, round_pts)
            from least_count.room_players
            where room_id = p_room and dropped
          ), '{}'::jsonb) || jsonb_build_object(v_sole::text, 0),
          'winners', jsonb_build_array(v_sole),
          'tied', '[]'::jsonb,
          'dropped', coalesce((
            select jsonb_agg(user_id)
            from least_count.room_players
            where room_id = p_room and dropped
          ), '[]'::jsonb)
        );
      else
        v_result := jsonb_build_object(
          'caller', null,
          'hands', '{}'::jsonb,
          'totals', '{}'::jsonb,
          'added', coalesce((
            select jsonb_object_agg(user_id::text, round_pts)
            from least_count.room_players
            where room_id = p_room and dropped
          ), '{}'::jsonb),
          'winners', '[]'::jsonb,
          'tied', '[]'::jsonb,
          'dropped', coalesce((
            select jsonb_agg(user_id)
            from least_count.room_players
            where room_id = p_room and dropped
          ), '[]'::jsonb)
        );
      end if;
      perform least_count.finish_round(p_room, v_result);
    elsif v_room.turn = v_user then
      select user_id into v_next
      from least_count.room_players
      where room_id = p_room and not out and not dropped
      order by (seat <= v_player.seat), seat
      limit 1;
      update least_count.rooms set turn = v_next where id = p_room;
    end if;
    return;
  end if;

  if v_room.host = v_user then
    select user_id into v_new_host
    from least_count.room_players
    where room_id = p_room and user_id <> v_user
    order by seat
    limit 1;
    if v_new_host is null then
      delete from least_count.rooms where id = p_room;
      return;
    end if;
    update least_count.rooms set host = v_new_host where id = p_room;
  end if;

  if v_room.result is not null then
    update least_count.rooms
    set result = coalesce(result, '{}'::jsonb) || jsonb_build_object(
      'left_players',
      coalesce(result->'left_players', '[]'::jsonb) ||
        jsonb_build_array(jsonb_build_object('user_id', v_user, 'name', v_player.name))
    )
    where id = p_room;
  end if;
  delete from least_count.hands where room_id = p_room and user_id = v_user;
  delete from least_count.scores where room_id = p_room and user_id = v_user;
  delete from least_count.room_players where room_id = p_room and user_id = v_user;
  if not exists (select 1 from least_count.room_players where room_id = p_room) then
    delete from least_count.rooms where id = p_room;
  end if;
end
$$;

create or replace function least_count.cleanup_pending_room_exits()
returns trigger
language plpgsql
security definer
set search_path = least_count, pg_temp
as $$
declare
  v_left jsonb;
  v_new_host uuid;
begin
  if old.status = 'playing' and new.status in ('finished', 'ended') then
    select jsonb_agg(jsonb_build_object('user_id', user_id, 'name', name))
    into v_left
    from least_count.room_players
    where room_id = new.id and leave_after_round;

    if v_left is not null then
      if exists (
        select 1 from least_count.room_players
        where room_id = new.id and user_id = new.host and leave_after_round
      ) then
        select user_id into v_new_host
        from least_count.room_players
        where room_id = new.id and not leave_after_round
        order by seat
        limit 1;
      end if;

      update least_count.rooms
      set host = coalesce(v_new_host, host),
          result = coalesce(result, '{}'::jsonb) || jsonb_build_object(
            'left_players',
            coalesce(result->'left_players', '[]'::jsonb) || v_left
          )
      where id = new.id;

      delete from least_count.hands
      where room_id = new.id
        and user_id in (
          select user_id from least_count.room_players
          where room_id = new.id and leave_after_round
        );
      delete from least_count.scores
      where room_id = new.id
        and user_id in (
          select user_id from least_count.room_players
          where room_id = new.id and leave_after_round
        );
      delete from least_count.room_players
      where room_id = new.id and leave_after_round;

      if not exists (select 1 from least_count.room_players where room_id = new.id) then
        delete from least_count.rooms where id = new.id;
      end if;
    end if;
  end if;
  return new;
end
$$;

drop trigger if exists cleanup_pending_room_exits on least_count.rooms;
create trigger cleanup_pending_room_exits
after update of status on least_count.rooms
for each row execute function least_count.cleanup_pending_room_exits();

revoke all on function least_count.cleanup_pending_room_exits() from public, anon, authenticated;
revoke all on function least_count.set_next_round_choice(uuid, text) from public, anon;
grant execute on function least_count.set_next_round_choice(uuid, text) to authenticated;
revoke all on function least_count.exit_room(uuid) from public, anon;
grant execute on function least_count.exit_room(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
