begin;

alter table least_count.room_players
  add column if not exists reaction_emoji text,
  add column if not exists reaction_at timestamptz;

alter table least_count.room_players
  drop constraint if exists room_players_reaction_emoji_check;

alter table least_count.room_players
  add constraint room_players_reaction_emoji_check
  check (reaction_emoji is null or reaction_emoji in ('👏', '😂', '😮', '🔥', '❤️', '😎'));

create or replace function least_count.react_to_room(p_room uuid, p_emoji text)
returns void
language plpgsql
security definer
set search_path = least_count, pg_temp
as $$
declare
  v_user uuid := least_count.assert_active_user();
begin
  if p_emoji is null or p_emoji not in ('👏', '😂', '😮', '🔥', '❤️', '😎') then
    raise exception 'Choose a supported reaction';
  end if;

  update least_count.room_players
  set reaction_emoji = p_emoji, reaction_at = clock_timestamp()
  where room_id = p_room and user_id = v_user;

  if not found then
    raise exception 'You are not a member of this room';
  end if;
end
$$;

revoke all on function least_count.react_to_room(uuid, text) from public, anon;
grant execute on function least_count.react_to_room(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;
