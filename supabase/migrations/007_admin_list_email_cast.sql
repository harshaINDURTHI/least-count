begin;

create or replace function least_count.admin_list_users(p_limit integer default 100, p_offset integer default 0)
returns table (
  id uuid,
  username text,
  email text,
  coins integer,
  games integer,
  wins integer,
  games_played integer,
  game_wins integer,
  is_disabled boolean
)
language plpgsql security definer
set search_path = least_count, auth, pg_temp
as $$
begin
  if not least_count.is_admin() then raise exception 'Admin access required'; end if;
  return query
    select p.id, p.username, u.email::text, p.coins, p.games, p.wins,
      p.games_played, p.game_wins, p.is_disabled
    from least_count.profiles p
    left join auth.users u on u.id = p.id
    order by p.username
    limit greatest(1, least(p_limit, 100))
    offset greatest(p_offset, 0);
end
$$;

notify pgrst, 'reload schema';
commit;
