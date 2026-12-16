-- Rules v2 (run after 001): round joker rank worth 0, drop a matching rank without drawing, opponents' points hidden.
alter table public.rooms add column if not exists joker text;

create table if not exists public.scores(room_id uuid references public.rooms on delete cascade, user_id uuid references public.profiles, score int not null default 0, primary key(room_id,user_id));
alter table public.scores enable row level security;
-- you see only your own points while playing; everyone's once the round is over
create policy "own score, all when round over" on public.scores for select to authenticated
  using (user_id = auth.uid() or exists(select 1 from public.rooms r where r.id = scores.room_id and r.status = 'finished'));
insert into public.scores(room_id,user_id,score) select room_id,user_id,score from public.room_players on conflict do nothing;

create or replace function public.cval(c text, j text) returns int language sql immutable as
$$ select case when c='XJ' or crank(c)=j then 0 else cval(c) end $$;
create or replace function public.htotal(h jsonb, j text) returns int language sql immutable as
$$ select coalesce(sum(cval(x #>> '{}', j)),0)::int from jsonb_array_elements(h) x $$;
-- 52 cards, no printed jokers: the joker is a random rank chosen each round
create or replace function public.new_deck() returns jsonb language sql as
$$ select jsonb_agg(r||s order by random()) from unnest(array['A','2','3','4','5','6','7','8','9','10','J','Q','K']) r, unnest(array['S','H','D','C']) s $$;

create or replace function public.start_game(p_room uuid) returns void language plpgsql security definer set search_path=public as $$
declare d jsonb; p record; n int; k int := 0; firstp uuid; j text;
begin
  if not exists(select 1 from rooms where id=p_room and host=auth.uid() and status in ('lobby','finished')) then raise exception 'Only the host can start'; end if;
  select count(*) into n from room_players where room_id=p_room;
  if n<2 then raise exception 'Need at least 2 players'; end if;
  d := new_deck();
  j := (array['A','2','3','4','5','6','7','8','9','10','J','Q','K'])[1+floor(random()*13)::int];
  delete from hands where room_id=p_room;
  for p in select user_id from room_players where room_id=p_room order by seat loop
    insert into hands(room_id,user_id,cards) values(p_room,p.user_id,jslice(d,k*7,7));
    insert into scores(room_id,user_id) values(p_room,p.user_id) on conflict do nothing;
    if k=0 then firstp := p.user_id; end if;
    k := k+1;
  end loop;
  update room_players set card_count=7 where room_id=p_room;
  insert into room_secrets(room_id,deck) values(p_room,jslice(d,n*7+1,200)) on conflict(room_id) do update set deck=excluded.deck;
  update rooms set status='playing', turn=firstp, round=round+1, result=null, joker=j, pile=jslice(d,n*7,1), deck_count=jsonb_array_length(jslice(d,n*7+1,200)) where id=p_room;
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
  select user_id into nxt from room_players where room_id=p_room order by (seat<=my), seat limit 1;
  update hands set cards=h where room_id=p_room and user_id=auth.uid();
  update room_secrets set deck=d where room_id=p_room;
  update room_players set card_count=jsonb_array_length(h) where room_id=p_room and user_id=auth.uid();
  update rooms set pile=r.pile, deck_count=jsonb_array_length(d), turn=nxt where id=p_room;
end $$;

create or replace function public.show_hand(p_room uuid) returns void language plpgsql security definer set search_path=public as $$
declare r rooms; mine int; lo int; p record; pts int; res jsonb;
begin
  select * into r from rooms where id=p_room for update;
  if r.status<>'playing' or r.turn is distinct from auth.uid() then raise exception 'Not your turn'; end if;
  select htotal(cards,r.joker) into mine from hands where room_id=p_room and user_id=auth.uid();
  if mine>10 then raise exception 'You need 10 points or fewer to show'; end if;
  select min(htotal(cards,r.joker)) into lo from hands where room_id=p_room and user_id<>auth.uid();
  res := jsonb_build_object('caller',auth.uid(),'hands','{}'::jsonb,'totals','{}'::jsonb,'added','{}'::jsonb,'winners','[]'::jsonb);
  for p in select user_id uid, cards, htotal(cards,r.joker) t from hands where room_id=p_room loop
    if p.uid=auth.uid() then pts := case when mine<lo then 0 else 40 end;
    else pts := case when mine<lo then p.t when p.t=lo then 0 else p.t end; end if;
    update scores set score=score+pts where room_id=p_room and user_id=p.uid;
    update profiles set games=games+1, wins=wins+(case when pts=0 then 1 else 0 end) where id=p.uid;
    res := jsonb_set(res,array['hands',p.uid::text],p.cards);
    res := jsonb_set(res,array['totals',p.uid::text],to_jsonb(p.t));
    res := jsonb_set(res,array['added',p.uid::text],to_jsonb(pts));
    if pts=0 then res := jsonb_set(res,'{winners}',(res->'winners') || to_jsonb(p.uid)); end if;
  end loop;
  update rooms set status='finished', turn=null, result=res where id=p_room;
end $$;

alter table public.room_players drop column if exists score;
revoke execute on function public.cval(text,text), public.htotal(jsonb,text) from public, anon;
notify pgrst, 'reload schema';
