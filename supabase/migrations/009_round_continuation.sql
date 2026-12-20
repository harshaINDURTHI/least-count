begin;

alter table least_count.room_players
  add column if not exists next_round_ready boolean not null default false;

create or replace function least_count.set_next_round_choice(p_room uuid, p_choice text)
returns void
language plpgsql
security definer
set search_path = least_count, pg_temp
as $$
declare
  v_user uuid := least_count.assert_active_user();
  v_room least_count.rooms%rowtype;
  v_new_host uuid;
  v_leaver_name text;
begin
  if p_choice is null or p_choice not in ('continue', 'quit') then
    raise exception 'Choose Continue or Quit';
  end if;

  select * into v_room from least_count.rooms where id = p_room for update;
  if not found or v_room.status not in ('finished', 'ended') then
    raise exception 'Choices are only available between rounds';
  end if;
  if not exists (
    select 1 from least_count.room_players
    where room_id = p_room and user_id = v_user
  ) then
    raise exception 'You are not a member of this room';
  end if;
  select name into v_leaver_name
  from least_count.room_players
  where room_id = p_room and user_id = v_user;

  if p_choice = 'continue' then
    update least_count.room_players
    set next_round_ready = true
    where room_id = p_room and user_id = v_user;
    return;
  end if;

  if v_room.host = v_user then
    select user_id into v_new_host
    from least_count.room_players
    where room_id = p_room and user_id <> v_user
    order by seat
    limit 1;
  end if;

  delete from least_count.hands where room_id = p_room and user_id = v_user;
  delete from least_count.scores where room_id = p_room and user_id = v_user;
  delete from least_count.room_players where room_id = p_room and user_id = v_user;

  update least_count.rooms
  set host = case when host = v_user and v_new_host is not null then v_new_host else host end,
      result = coalesce(result, '{}'::jsonb) || jsonb_build_object(
        'left_players',
        coalesce(result->'left_players', '[]'::jsonb) ||
          jsonb_build_array(jsonb_build_object('user_id', v_user, 'name', v_leaver_name))
      )
  where id = p_room;
end
$$;

revoke all on function least_count.set_next_round_choice(uuid, text) from public, anon;
grant execute on function least_count.set_next_round_choice(uuid, text) to authenticated;

create or replace function least_count.enforce_round_readiness()
returns trigger
language plpgsql
security definer
set search_path = least_count, pg_temp
as $$
begin
  if old.status in ('finished', 'ended')
    and new.status = 'playing'
    and exists (
      select 1 from least_count.room_players
      where room_id = new.id and not next_round_ready
    ) then
    raise exception 'Every player must choose Continue or Quit before the host can deal';
  end if;

  if old.status in ('lobby', 'finished', 'ended') and new.status = 'playing' then
    update least_count.room_players
    set next_round_ready = false
    where room_id = new.id;
  end if;

  return new;
end
$$;

drop trigger if exists enforce_round_readiness on least_count.rooms;
create trigger enforce_round_readiness
before update of status on least_count.rooms
for each row execute function least_count.enforce_round_readiness();

notify pgrst, 'reload schema';
commit;
