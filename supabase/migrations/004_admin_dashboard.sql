-- Admin access is granted manually from the Supabase SQL editor:
-- insert into public.admin_users (user_id) values ('AUTH_USER_UUID');
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;

create policy "admins read own grant" on public.admin_users
  for select to authenticated using (user_id = auth.uid());

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid())
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

create or replace function public.admin_list_users(p_limit int default 100, p_offset int default 0)
returns table (
  id uuid,
  username text,
  email text,
  coins int,
  games int,
  wins int,
  games_played int,
  game_wins int,
  is_disabled boolean
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  return query
    select p.id, p.username, u.email, p.coins, p.games, p.wins, p.games_played, p.game_wins,
      coalesce(u.banned_until > now(), false)
    from public.profiles p
    left join auth.users u on u.id = p.id
    order by p.username
    limit greatest(1, least(p_limit, 100))
    offset greatest(p_offset, 0);
end
$$;
revoke all on function public.admin_list_users(int, int) from public, anon;
grant execute on function public.admin_list_users(int, int) to authenticated;

create policy "admin full access profiles" on public.profiles
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin full access rooms" on public.rooms
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin full access room players" on public.room_players
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin full access hands" on public.hands
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin full access room secrets" on public.room_secrets
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin full access scores" on public.scores
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin full access coin ledger" on public.coin_ledger
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.profiles, public.rooms, public.room_players,
  public.hands, public.room_secrets, public.scores, public.coin_ledger to authenticated;
grant usage, select on sequence public.coin_ledger_id_seq to authenticated;

notify pgrst, 'reload schema';
