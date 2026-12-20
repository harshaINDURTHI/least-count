begin;

alter table least_count.rooms
  add column if not exists show_limit integer not null default 10;

alter table least_count.rooms
  drop constraint if exists rooms_show_limit_check;
alter table least_count.rooms
  add constraint rooms_show_limit_check check (show_limit between 7 and 10);

drop function if exists least_count.create_room(integer, integer, integer, integer, integer, integer, text);
drop function if exists least_count.create_room(integer, integer, integer, integer, integer, integer, text, integer);

create function least_count.create_room(
  p_game_score integer default 200,
  p_full_count integer default 80,
  p_open_drop integer default 20,
  p_middle_drop integer default 40,
  p_tie_value integer default 1,
  p_bet integer default 0,
  p_theme text default 'classic',
  p_show_limit integer default 10
) returns uuid language plpgsql security definer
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

  loop
    v_code := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 5));
    exit when not exists (select 1 from least_count.rooms where code = v_code);
  end loop;

  insert into least_count.rooms(
    code, host, game_score, full_count, open_drop, middle_drop, tie_value, bet, theme, show_limit
  ) values (
    v_code, v_user, p_game_score, p_full_count, p_open_drop, p_middle_drop, p_tie_value, p_bet, p_theme, p_show_limit
  ) returning id into v_id;

  insert into least_count.room_players(room_id, user_id, name, seat)
  values(v_id, v_user, v_name, 0);
  insert into least_count.scores(room_id, user_id)
  values(v_id, v_user);
  return v_id;
end
$$;

revoke all on function least_count.create_room(integer, integer, integer, integer, integer, integer, text, integer)
  from public, anon;
grant execute on function least_count.create_room(integer, integer, integer, integer, integer, integer, text, integer)
  to authenticated;

create or replace function least_count.show_hand(p_room uuid)
returns void language plpgsql security definer
set search_path = least_count, pg_temp
as $$
declare
  v_room least_count.rooms%rowtype;
  v_mine integer;
  v_low integer;
  v_player record;
  v_points integer;
  v_result jsonb;
begin
  perform least_count.assert_active_user();
  select * into v_room from least_count.rooms where id = p_room for update;
  if v_room.status <> 'playing' or v_room.turn is distinct from auth.uid() then raise exception 'Not your turn'; end if;
  if not exists (
    select 1 from least_count.room_players
    where room_id = p_room and user_id = auth.uid() and not out and not dropped
  ) then raise exception 'You are not an active player in this room'; end if;

  select least_count.hand_total(cards, v_room.joker) into v_mine
  from least_count.hands where room_id = p_room and user_id = auth.uid();
  if v_mine > v_room.show_limit then
    raise exception 'You need % points or fewer to show', v_room.show_limit;
  end if;
  select min(least_count.hand_total(cards, v_room.joker)) into v_low
  from least_count.hands where room_id = p_room and user_id <> auth.uid();
  v_result := jsonb_build_object(
    'caller', auth.uid(),
    'hands', '{}'::jsonb,
    'totals', '{}'::jsonb,
    'added', coalesce((select jsonb_object_agg(user_id::text, round_pts)
      from least_count.room_players where room_id = p_room and dropped), '{}'::jsonb),
    'winners', '[]'::jsonb,
    'tied', '[]'::jsonb,
    'dropped', coalesce((select jsonb_agg(user_id)
      from least_count.room_players where room_id = p_room and dropped), '[]'::jsonb)
  );
  for v_player in
    select user_id, cards, least_count.hand_total(cards, v_room.joker) as total
    from least_count.hands where room_id = p_room
  loop
    if v_mine < v_low then
      v_points := case when v_player.user_id = auth.uid() then 0 else v_player.total end;
    elsif v_mine = v_low then
      v_points := case when v_player.user_id = auth.uid() or v_player.total = v_low then v_room.tie_value else v_player.total end;
    else
      v_points := case when v_player.user_id = auth.uid() then v_room.full_count when v_player.total = v_low then 0 else v_player.total end;
    end if;
    update least_count.scores set score = score + v_points
    where room_id = p_room and user_id = v_player.user_id;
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

notify pgrst, 'reload schema';
commit;
