begin;

create function least_count.spectate_game(p_room uuid)
returns void
language plpgsql
security definer
set search_path = least_count, pg_temp
as $$
declare
  v_user uuid := least_count.assert_active_user();
  v_room least_count.rooms%rowtype;
  v_player least_count.room_players%rowtype;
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
  if not found or v_room.status <> 'playing' then
    raise exception 'You can only exit an active game';
  end if;

  select * into v_player
  from least_count.room_players
  where room_id = p_room and user_id = v_user
  for update;
  if not found then raise exception 'You are not a member of this room'; end if;
  if v_player.out or v_player.dropped then return; end if;

  update least_count.room_players
  set dropped = true, card_count = 0, round_pts = 0
  where room_id = p_room and user_id = v_user;
  delete from least_count.hands
  where room_id = p_room and user_id = v_user;

  select count(*) into v_remaining
  from least_count.room_players
  where room_id = p_room and not out and not dropped;
  if v_remaining = 0 then raise exception 'No active players remain in this round'; end if;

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
    perform least_count.finish_round(p_room, v_result);
  elsif v_room.turn = v_user then
    select user_id into v_next
    from least_count.room_players
    where room_id = p_room and not out and not dropped
    order by (seat <= v_player.seat), seat
    limit 1;
    update least_count.rooms
    set turn = v_next
    where id = p_room;
  end if;
end
$$;

revoke all on function least_count.spectate_game(uuid) from public, anon;
grant execute on function least_count.spectate_game(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
