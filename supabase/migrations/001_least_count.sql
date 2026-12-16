-- Least Count: schema, RLS and server-side game logic. Run in Supabase SQL Editor.
create table public.profiles(id uuid primary key references auth.users on delete cascade, username text unique not null, games int not null default 0, wins int not null default 0);
create table public.rooms(id uuid primary key default gen_random_uuid(), code text unique not null, host uuid not null references public.profiles, status text not null default 'lobby', turn uuid, round int not null default 0, pile jsonb not null default '[]', deck_count int not null default 0, result jsonb);
create table public.room_players(room_id uuid references public.rooms on delete cascade, user_id uuid references public.profiles, name text not null, seat int not null, card_count int not null default 0, score int not null default 0, primary key(room_id,user_id));
create table public.hands(room_id uuid references public.rooms on delete cascade, user_id uuid references public.profiles, cards jsonb not null default '[]', primary key(room_id,user_id));
create table public.room_secrets(room_id uuid primary key references public.rooms on delete cascade, deck jsonb not null default '[]');
alter table public.profiles enable row level security; alter table public.rooms enable row level security;
alter table public.room_players enable row level security; alter table public.hands enable row level security;
alter table public.room_secrets enable row level security; -- no policies: deck is unreadable from the browser

create function public.is_member(rid uuid) returns boolean language sql security definer set search_path=public as
$$ select exists(select 1 from room_players where room_id=rid and user_id=auth.uid()) $$;
create policy "profiles readable" on public.profiles for select to authenticated using (true);
create policy "members read room" on public.rooms for select to authenticated using (is_member(id));
create policy "members read players" on public.room_players for select to authenticated using (is_member(room_id));
create policy "own hand only" on public.hands for select to authenticated using (user_id = auth.uid());

create function public.handle_new_user() returns trigger language plpgsql security definer set search_path=public as
$$ begin insert into profiles(id,username) values(new.id, coalesce(new.raw_user_meta_data->>'username', split_part(new.email,'@',1))); return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- helpers
create function public.crank(c text) returns text language sql immutable as $$ select left(c, length(c)-1) $$;
create function public.cval(c text) returns int language sql immutable as
$$ select case when c='XJ' then 0 else case crank(c) when 'A' then 1 when 'J' then 10 when 'Q' then 10 when 'K' then 10 else crank(c)::int end end $$;
create function public.htotal(h jsonb) returns int language sql immutable as
$$ select coalesce(sum(cval(x #>> '{}')),0)::int from jsonb_array_elements(h) x $$;
create function public.jslice(a jsonb, skip int, n int) returns jsonb language sql immutable as
$$ select coalesce(jsonb_agg(x order by i),'[]'::jsonb) from jsonb_array_elements(a) with ordinality t(x,i) where i>skip and i<=skip+n $$;
create function public.new_deck() returns jsonb language sql as
$$ select jsonb_agg(c order by random()) from (
   select r||s as c from unnest(array['A','2','3','4','5','6','7','8','9','10','J','Q','K']) r, unnest(array['S','H','D','C']) s
   union all select 'XJ' union all select 'XJ') t $$;

-- game actions (the only way to change game state)
create function public.create_room() returns uuid language plpgsql security definer set search_path=public as $$
declare rid uuid; c text; uname text;
begin
  select username into uname from profiles where id=auth.uid();
  if uname is null then raise exception 'Profile not found'; end if;
  loop c := upper(substr(md5(random()::text),1,5)); exit when not exists(select 1 from rooms where code=c); end loop;
  insert into rooms(code,host) values(c,auth.uid()) returning id into rid;
  insert into room_players(room_id,user_id,name,seat) values(rid,auth.uid(),uname,0);
  return rid;
end $$;

create function public.join_room(p_code text) returns uuid language plpgsql security definer set search_path=public as $$
declare r rooms; uname text; n int;
begin
  select * into r from rooms where code=upper(trim(p_code));
  if r.id is null then raise exception 'Room not found'; end if;
  if exists(select 1 from room_players where room_id=r.id and user_id=auth.uid()) then return r.id; end if;
  if r.status<>'lobby' then raise exception 'Game already started'; end if;
  select count(*) into n from room_players where room_id=r.id;
  if n>=6 then raise exception 'Room is full (6 players)'; end if;
  select username into uname from profiles where id=auth.uid();
  insert into room_players(room_id,user_id,name,seat) values(r.id,auth.uid(),uname,n);
  return r.id;
end $$;

create function public.start_game(p_room uuid) returns void language plpgsql security definer set search_path=public as $$
declare d jsonb; p record; n int; k int := 0; first uuid;
begin
  if not exists(select 1 from rooms where id=p_room and host=auth.uid() and status in ('lobby','finished')) then raise exception 'Only the host can start'; end if;
  select count(*) into n from room_players where room_id=p_room;
  if n<2 then raise exception 'Need at least 2 players'; end if;
  d := new_deck();
  delete from hands where room_id=p_room;
  for p in select user_id from room_players where room_id=p_room order by seat loop
    insert into hands(room_id,user_id,cards) values(p_room,p.user_id,jslice(d,k*7,7));
    if k=0 then first := p.user_id; end if;
    k := k+1;
  end loop;
  update room_players set card_count=7 where room_id=p_room;
  insert into room_secrets(room_id,deck) values(p_room,jslice(d,n*7+1,200)) on conflict(room_id) do update set deck=excluded.deck;
  update rooms set status='playing', turn=first, round=round+1, result=null, pile=jslice(d,n*7,1), deck_count=jsonb_array_length(jslice(d,n*7+1,200)) where id=p_room;
end $$;

-- discard 1+ cards of the same rank, then draw from 'deck' or take the top of the 'pile'
create function public.play_turn(p_room uuid, p_idx int[], p_source text) returns void language plpgsql security definer set search_path=public as $$
declare r rooms; h jsonb; d jsonb; keep jsonb:='[]'; discards jsonb:='[]'; i int; drawn jsonb; nxt uuid; my int;
begin
  select * into r from rooms where id=p_room for update;
  if r.status<>'playing' or r.turn is distinct from auth.uid() then raise exception 'Not your turn'; end if;
  select cards into h from hands where room_id=p_room and user_id=auth.uid();
  select deck into d from room_secrets where room_id=p_room;
  if coalesce(array_length(p_idx,1),0)=0 then raise exception 'Select cards to discard'; end if;
  for i in 0..jsonb_array_length(h)-1 loop
    if i = any(p_idx) then discards := discards || (h->i); else keep := keep || (h->i); end if;
  end loop;
  if jsonb_array_length(discards)<>array_length(p_idx,1) or (select count(distinct crank(x #>> '{}')) from jsonb_array_elements(discards) x)<>1 then
    raise exception 'Discard cards of one rank only'; end if;
  if p_source='pile' then
    if jsonb_array_length(r.pile)=0 then raise exception 'Pile is empty'; end if;
    drawn := r.pile->(jsonb_array_length(r.pile)-1);
    r.pile := r.pile - (jsonb_array_length(r.pile)-1);
  else
    if jsonb_array_length(d)=0 then
      if jsonb_array_length(r.pile)<2 then raise exception 'No cards left to draw'; end if;
      d := (select jsonb_agg(x order by random()) from jsonb_array_elements(r.pile - (jsonb_array_length(r.pile)-1)) x);
      r.pile := jsonb_build_array(r.pile->(jsonb_array_length(r.pile)-1));
    end if;
    drawn := d->0; d := jslice(d,1,500);
  end if;
  h := keep || drawn;
  r.pile := r.pile || discards;
  select seat into my from room_players where room_id=p_room and user_id=auth.uid();
  select user_id into nxt from room_players where room_id=p_room order by (seat<=my), seat limit 1;
  update hands set cards=h where room_id=p_room and user_id=auth.uid();
  update room_secrets set deck=d where room_id=p_room;
  update room_players set card_count=jsonb_array_length(h) where room_id=p_room and user_id=auth.uid();
  update rooms set pile=r.pile, deck_count=jsonb_array_length(d), turn=nxt where id=p_room;
end $$;

-- "Show": allowed at the start of your turn with 10 or fewer points.
-- Lowest total wins the round (0 points). If another player ties or beats the caller, the caller takes +40.
create function public.show_hand(p_room uuid) returns void language plpgsql security definer set search_path=public as $$
declare r rooms; mine int; lo int; p record; add int; res jsonb;
begin
  select * into r from rooms where id=p_room for update;
  if r.status<>'playing' or r.turn is distinct from auth.uid() then raise exception 'Not your turn'; end if;
  select htotal(cards) into mine from hands where room_id=p_room and user_id=auth.uid();
  if mine>10 then raise exception 'You need 10 points or fewer to show'; end if;
  select min(htotal(cards)) into lo from hands where room_id=p_room and user_id<>auth.uid();
  res := jsonb_build_object('caller',auth.uid(),'hands','{}'::jsonb,'added','{}'::jsonb,'winners','[]'::jsonb);
  for p in select user_id uid, cards, htotal(cards) t from hands where room_id=p_room loop
    if p.uid=auth.uid() then add := case when mine<lo then 0 else 40 end;
    else add := case when mine<lo then p.t when p.t=lo then 0 else p.t end; end if;
    update room_players set score=score+add where room_id=p_room and user_id=p.uid;
    update profiles set games=games+1, wins=wins+(case when add=0 then 1 else 0 end) where id=p.uid;
    res := jsonb_set(res,array['hands',p.uid::text],p.cards);
    res := jsonb_set(res,array['added',p.uid::text],to_jsonb(add));
    if add=0 then res := jsonb_set(res,'{winners}',(res->'winners') || to_jsonb(p.uid)); end if;
  end loop;
  update rooms set status='finished', turn=null, result=res where id=p_room;
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on function is_member(uuid), create_room(), join_room(text), start_game(uuid), play_turn(uuid,int[],text), show_hand(uuid) to authenticated;
alter publication supabase_realtime add table rooms, room_players, hands;
