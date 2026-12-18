-- Phase 1: room settings, rotating starter, drops, eliminations, tie rule and coin betting.
-- Run after 001 and 002. Safe to run more than once. The existing web client keeps working: create_room() still works with no arguments.

-- ---------------------------------------------------------------- schema
alter table public.profiles
  add column if not exists coins int not null default 500 check (coins >= 0),
  add column if not exists games_played int not null default 0,
  add column if not exists game_wins int not null default 0;

alter table public.rooms
  add column if not exists game_score int not null default 200,
  add column if not exists full_count int not null default 80,
  add column if not exists open_drop int not null default 20,
  add column if not exists middle_drop int not null default 40,
  add column if not exists tie_value int not null default 1,
  add column if not exists bet int not null default 0,
  add column if not exists theme text not null default 'classic',
  add column if not exists pot int not null default 0,
  add column if not exists starter_seat int not null default -1;

alter table public.room_players
  add column if not exists out boolean not null default false,       -- reached the game score: spectator now
  add column if not exists dropped boolean not null default false,   -- dropped from the current round
  add column if not exists has_played boolean not null default false,-- played a turn this round (open vs middle drop)
  add column if not exists in_round boolean not null default false,  -- was dealt in this round
  add column if not exists round_pts int not null default 0;         -- points added this round by dropping

-- every coin movement is recorded, for the statistics screen
create table if not exists public.coin_ledger(
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles on delete cascade,
  room_id uuid references public.rooms on delete set null,
  room_code text,
  delta int not null,
  reason text not null,
  created_at timestamptz not null default now());
alter table public.coin_ledger enable row level security;
drop policy if exists "own ledger" on public.coin_ledger;
create policy "own ledger" on public.coin_ledger for select to authenticated using (user_id = auth.uid());

-- running game totals are visible to everyone in the room, at all times
drop policy if exists "own score, all when round over" on public.scores;
drop policy if exists "members read scores" on public.scores;
create policy "members read scores" on public.scores for select to authenticated using (is_member(room_id));
do $$ begin alter publication supabase_realtime add table public.scores; exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- rooms
drop function if exists public.create_room();
create or replace function public.create_room(
  p_game_score int default 200, p_full_count int default 80, p_open_drop int default 20,
  p_middle_drop int default 40, p_tie_value int default 1, p_bet int default 0, p_theme text default 'classic')
returns uuid language plpgsql security definer set search_path=public as $$
declare rid uuid; c text; uname text; bal int;
begin
  select username, coins into uname, bal from profiles where id=auth.uid();
  if uname is null then raise exception 'Profile not found'; end if;
  if p_game_score not between 50 and 1000 then raise exception 'Game total score must be between 50 and 1000'; end if;
  if p_full_count not between 0 and p_game_score or p_open_drop not between 0 and p_game_score or p_middle_drop not between 0 and p_game_score then
    raise exception 'Full count and drop values must be between 0 and the game total score'; end if;
  if p_tie_value not between 0 and p_game_score then raise exception 'Tie value must be between 0 and the game total score'; end if;
  if p_bet < 0 then raise exception 'Bet cannot be negative'; end if;
  if p_bet > bal then raise exception 'You only have % coins', bal; end if;
  if length(coalesce(p_theme,''))=0 or length(p_theme)>30 then raise exception 'Invalid theme'; end if;
  loop c := upper(substr(md5(random()::text),1,5)); exit when not exists(select 1 from rooms where code=c); end loop;
  insert into rooms(code,host,game_score,full_count,open_drop,middle_drop,tie_value,bet,theme)
    values(c,auth.uid(),p_game_score,p_full_count,p_open_drop,p_middle_drop,p_tie_value,p_bet,p_theme) returning id into rid;
  insert into room_players(room_id,user_id,name,seat) values(rid,auth.uid(),uname,0);
  insert into scores(room_id,user_id) values(rid,auth.uid());
  return rid;
end $$;

create or replace function public.join_room(p_code text) returns uuid language plpgsql security definer set search_path=public as $$
declare r rooms; uname text; n int; bal int;
begin
  select * into r from rooms where code=upper(trim(p_code));
  if r.id is null then raise exception 'Room not found'; end if;
  if exists(select 1 from room_players where room_id=r.id and user_id=auth.uid()) then return r.id; end if;
  if r.status not in ('lobby','ended') then raise exception 'Game already started'; end if;
  select count(*) into n from room_players where room_id=r.id;
  if n>=6 then raise exception 'Room is full (6 players)'; end if;
  select username, coins into uname, bal from profiles where id=auth.uid();
  if bal < r.bet then raise exception 'This room needs a bet of % coins and you have %', r.bet, bal; end if;
  insert into room_players(room_id,user_id,name,seat)
    values(r.id,auth.uid(),uname,(select coalesce(max(seat),-1)+1 from room_players where room_id=r.id));
  insert into scores(room_id,user_id) values(r.id,auth.uid()) on conflict do nothing;
  return r.id;
end $$;

-- a non-host player can walk out while no game is running
create or replace function public.leave_room(p_room uuid) returns void language plpgsql security definer set search_path=public as $$
begin
  if not exists(select 1 from rooms where id=p_room and status in ('lobby','ended') and host<>auth.uid()) then
    raise exception 'You can only leave between games, and the host cannot leave'; end if;
  delete from scores where room_id=p_room and user_id=auth.uid();
  delete from room_players where room_id=p_room and user_id=auth.uid();
end $$;

-- ---------------------------------------------------------------- game end
-- pays the pot to the winner(s) and closes the game
create or replace function public.settle_game(p_room uuid, p_res jsonb) returns void language plpgsql security definer set search_path=public as $$
declare r rooms; w uuid[]; share int := 0; rem int := 0; i int; lo int;
begin
  select * into r from rooms where id=p_room;
  select array_agg(user_id) into w from room_players where room_id=p_room and not out;
  if w is null then   -- everyone went out in the same round: lowest total wins
    select min(score) into lo from scores where room_id=p_room;
    select array_agg(user_id) into w from scores where room_id=p_room and score=lo;
  end if;
  if r.pot>0 then
    share := r.pot / cardinality(w); rem := r.pot - share*cardinality(w);
    for i in 1..cardinality(w) loop
      update profiles set coins=coins+share+(case when i=1 then rem else 0 end) where id=w[i];
      insert into coin_ledger(user_id,room_id,room_code,delta,reason) values(w[i],p_room,r.code,share+(case when i=1 then rem else 0 end),'win');
    end loop;
  end if;
  update profiles set games_played=games_played+1 where id in (select user_id from room_players where room_id=p_room);
  update profiles set game_wins=game_wins+1 where id = any(w);
  update rooms set status='ended', turn=null,
    result=p_res || jsonb_build_object('game_over',true,'game_winners',to_jsonb(w),'pot',r.pot,'share',share) where id=p_room;
end $$;

-- called when a round finishes: eliminates players at the game score, updates stats, then continues or ends the game
create or replace function public.finish_round(p_room uuid, p_res jsonb) returns void language plpgsql security definer set search_path=public as $$
declare r rooms; elim jsonb; n_active int;
begin
  select * into r from rooms where id=p_room;
  with u as (
    update room_players rp set out=true from scores s
    where rp.room_id=p_room and s.room_id=p_room and s.user_id=rp.user_id and s.score>=r.game_score and not rp.out
    returning rp.user_id)
  select coalesce(jsonb_agg(user_id),'[]'::jsonb) into elim from u;
  p_res := p_res || jsonb_build_object('eliminated',elim);
  update profiles set games=games+1 where id in (select user_id from room_players where room_id=p_room and in_round);
  update profiles set wins=wins+1 where id in (select (x #>> '{}')::uuid from jsonb_array_elements(p_res->'winners') x);
  select count(*) into n_active from room_players where room_id=p_room and not out;
  if n_active>=2 then
    update rooms set status='finished', turn=null, result=p_res where id=p_room;
  else
    perform settle_game(p_room, p_res);
  end if;
end $$;

-- ---------------------------------------------------------------- gameplay
create or replace function public.start_game(p_room uuid) returns void language plpgsql security definer set search_path=public as $$
declare r rooms; d jsonb; p record; n int; k int := 0; v_new boolean; v_round int; v_prev int; v_seat int; v_first uuid; v_joker text; v_pot int;
begin
  select * into r from rooms where id=p_room for update;
  if r.id is null or r.host is distinct from auth.uid() or r.status not in ('lobby','finished','ended') then raise exception 'Only the host can start'; end if;
  v_new := r.status in ('lobby','ended');
  v_pot := r.pot; v_round := r.round; v_prev := r.starter_seat;
  if v_new then   -- a fresh game: reset totals, stake the bet
    v_round := 0; v_prev := -1;
    update room_players set out=false where room_id=p_room;
    update scores set score=0 where room_id=p_room;
    insert into scores(room_id,user_id) select room_id,user_id from room_players where room_id=p_room on conflict do nothing;
    select count(*) into n from room_players where room_id=p_room;
    if n<2 then raise exception 'Need at least 2 players'; end if;
    if r.bet>0 then
      for p in select rp.name, pr.coins from room_players rp join profiles pr on pr.id=rp.user_id where rp.room_id=p_room loop
        if p.coins<r.bet then raise exception '% does not have enough coins for the bet of %', p.name, r.bet; end if;
      end loop;
      update profiles set coins=coins-r.bet where id in (select user_id from room_players where room_id=p_room);
      insert into coin_ledger(user_id,room_id,room_code,delta,reason)
        select user_id,p_room,r.code,-r.bet,'stake' from room_players where room_id=p_room;
    end if;
    v_pot := r.bet*n;
  end if;

  select count(*) into n from room_players where room_id=p_room and not out;
  if n<2 then raise exception 'Need at least 2 players'; end if;
  -- the starter moves to the next active seat each round, in order
  select seat into v_seat from room_players where room_id=p_room and not out and seat>v_prev order by seat limit 1;
  if v_seat is null then select min(seat) into v_seat from room_players where room_id=p_room and not out; end if;
  select user_id into v_first from room_players where room_id=p_room and seat=v_seat;

  d := new_deck();
  v_joker := (array['A','2','3','4','5','6','7','8','9','10','J','Q','K'])[1+floor(random()*13)::int];
  delete from hands where room_id=p_room;
  for p in select user_id from room_players where room_id=p_room and not out order by seat loop
    insert into hands(room_id,user_id,cards) values(p_room,p.user_id,jslice(d,k*7,7));
    k := k+1;
  end loop;
  update room_players set card_count=case when out then 0 else 7 end, has_played=false, dropped=false, round_pts=0, in_round=not out where room_id=p_room;
  insert into room_secrets(room_id,deck) values(p_room,jslice(d,n*7+1,200)) on conflict(room_id) do update set deck=excluded.deck;
  update rooms set status='playing', turn=v_first, round=v_round+1, result=null, joker=v_joker, starter_seat=v_seat, pot=v_pot,
    pile=jslice(d,n*7,1), deck_count=jsonb_array_length(jslice(d,n*7+1,200)) where id=p_room;
end $$;

-- p_source: 'deck' | 'pile' | 'none' ('none' only if the discarded rank matches the top pile card)
create or replace function public.play_turn(p_room uuid, p_idx int[], p_source text) returns void language plpgsql security definer set search_path=public as $$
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
  if p_source='none' then
    if jsonb_array_length(r.pile)=0 or crank(r.pile->>(jsonb_array_length(r.pile)-1)) <> crank(discards->>0) then
      raise exception 'To skip drawing, drop cards matching the top pile card'; end if;
  elsif p_source='pile' then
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
  h := case when drawn is null then keep else keep || drawn end;
  r.pile := r.pile || discards;
  select seat into my from room_players where room_id=p_room and user_id=auth.uid();
  -- next player: skips anyone who is out of the game or has dropped this round
  select user_id into nxt from room_players where room_id=p_room and not out and not dropped order by (seat<=my), seat limit 1;
  update hands set cards=h where room_id=p_room and user_id=auth.uid();
  update room_secrets set deck=d where room_id=p_room;
  update room_players set card_count=jsonb_array_length(h), has_played=true where room_id=p_room and user_id=auth.uid();
  update rooms set pile=r.pile, deck_count=jsonb_array_length(d), turn=nxt where id=p_room;
end $$;

-- Show: allowed at the start of your turn with 10 or fewer points.
--   caller strictly lowest        -> caller 0, everyone else adds their hand total
--   caller ties the lowest        -> caller and every tied player get tie_value, the rest add their hand total
--   someone beats the caller      -> caller gets full_count, the lowest hand(s) get 0, the rest add their hand total
create or replace function public.show_hand(p_room uuid) returns void language plpgsql security definer set search_path=public as $$
declare r rooms; mine int; lo int; p record; pts int; res jsonb;
begin
  select * into r from rooms where id=p_room for update;
  if r.status<>'playing' or r.turn is distinct from auth.uid() then raise exception 'Not your turn'; end if;
  select htotal(cards,r.joker) into mine from hands where room_id=p_room and user_id=auth.uid();
  if mine>10 then raise exception 'You need 10 points or fewer to show'; end if;
  select min(htotal(cards,r.joker)) into lo from hands where room_id=p_room and user_id<>auth.uid();
  res := jsonb_build_object('caller',auth.uid(),'hands','{}'::jsonb,'totals','{}'::jsonb,
    'added', coalesce((select jsonb_object_agg(user_id::text,round_pts) from room_players where room_id=p_room and dropped),'{}'::jsonb),
    'winners','[]'::jsonb,'tied','[]'::jsonb,
    'dropped', coalesce((select jsonb_agg(user_id) from room_players where room_id=p_room and dropped),'[]'::jsonb));
  for p in select user_id uid, cards, htotal(cards,r.joker) t from hands where room_id=p_room loop
    if mine<lo then pts := case when p.uid=auth.uid() then 0 else p.t end;
    elsif mine=lo then pts := case when p.uid=auth.uid() or p.t=lo then r.tie_value else p.t end;
    else pts := case when p.uid=auth.uid() then r.full_count when p.t=lo then 0 else p.t end;
    end if;
    update scores set score=score+pts where room_id=p_room and user_id=p.uid;
    res := jsonb_set(res,array['hands',p.uid::text],p.cards);
    res := jsonb_set(res,array['totals',p.uid::text],to_jsonb(p.t));
    res := jsonb_set(res,array['added',p.uid::text],to_jsonb(pts));
    if mine=lo then
      if p.uid=auth.uid() or p.t=lo then res := jsonb_set(res,'{tied}',(res->'tied') || to_jsonb(p.uid)); end if;
    elsif pts=0 then res := jsonb_set(res,'{winners}',(res->'winners') || to_jsonb(p.uid)); end if;
  end loop;
  perform finish_round(p_room, res);
end $$;

-- Drop: leave the current round on your turn. Open drop = before your first turn, middle drop = after it.
create or replace function public.drop_game(p_room uuid) returns void language plpgsql security definer set search_path=public as $$
declare r rooms; me room_players; pen int; nxt uuid; sole uuid; left_cnt int; res jsonb; sole_hand jsonb;
begin
  select * into r from rooms where id=p_room for update;
  if r.status<>'playing' or r.turn is distinct from auth.uid() then raise exception 'You can only drop on your turn'; end if;
  select * into me from room_players where room_id=p_room and user_id=auth.uid();
  pen := case when me.has_played then r.middle_drop else r.open_drop end;
  update scores set score=score+pen where room_id=p_room and user_id=auth.uid();
  update room_players set dropped=true, card_count=0, round_pts=pen where room_id=p_room and user_id=auth.uid();
  delete from hands where room_id=p_room and user_id=auth.uid();
  select count(*) into left_cnt from room_players where room_id=p_room and not out and not dropped;
  if left_cnt=1 then   -- everyone else dropped: the last player standing wins the round with 0
    select user_id into sole from room_players where room_id=p_room and not out and not dropped;
    select cards into sole_hand from hands where room_id=p_room and user_id=sole;
    res := jsonb_build_object('caller',null,'hands',jsonb_build_object(sole::text,sole_hand),
      'totals',jsonb_build_object(sole::text,htotal(sole_hand,r.joker)),
      'added',coalesce((select jsonb_object_agg(user_id::text,round_pts) from room_players where room_id=p_room and dropped),'{}'::jsonb)
              || jsonb_build_object(sole::text,0),
      'winners',jsonb_build_array(sole),'tied','[]'::jsonb,
      'dropped',coalesce((select jsonb_agg(user_id) from room_players where room_id=p_room and dropped),'[]'::jsonb));
    perform finish_round(p_room, res);
  else
    select user_id into nxt from room_players where room_id=p_room and not out and not dropped order by (seat<=me.seat), seat limit 1;
    update rooms set turn=nxt where id=p_room;
  end if;
end $$;

-- ---------------------------------------------------------------- permissions
revoke execute on function public.create_room(int,int,int,int,int,int,text), public.leave_room(uuid), public.drop_game(uuid),
  public.settle_game(uuid,jsonb), public.finish_round(uuid,jsonb) from public, anon;
revoke execute on function public.settle_game(uuid,jsonb), public.finish_round(uuid,jsonb) from authenticated;
grant execute on function public.create_room(int,int,int,int,int,int,text), public.leave_room(uuid), public.drop_game(uuid) to authenticated;
notify pgrst, 'reload schema';
