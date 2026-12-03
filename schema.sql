-- BANDROOM schema. Run once in Supabase SQL editor.
-- Also in Auth settings: turn OFF "Confirm email".
create extension if not exists pgcrypto;

create table public.settings (
  id int primary key default 1 check (id = 1),
  submissions_open boolean not null default true,
  voting_open boolean not null default false,
  voting_closed boolean not null default false,
  reveal_submitters boolean not null default true,
  setlist_published boolean not null default false,
  max_members int not null default 5
);
insert into public.settings default values;

-- The band join code lives here, not in settings: RLS enabled with no
-- policies and all client grants revoked, so no client can read or write
-- it. Only the security-definer functions below touch it.
create table public.band_auth (
  id smallint primary key default 1 check (id = 1),
  join_code text,
  updated_at timestamptz not null default now()
);
insert into public.band_auth (id) values (1);

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  username text not null check (username ~ '^[a-z0-9_]{3,20}$'),
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index profiles_username_key on public.profiles (lower(username));

create table public.songs (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  url text not null check (url ~* '^https?://(www\.|m\.|open\.|on\.)?(youtube\.com|youtu\.be|spotify\.com|soundcloud\.com)/'),
  created_at timestamptz not null default now()
);
create table public.votes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  song_id uuid not null references public.songs(id) on delete cascade,
  points int not null check (points between 0 and 3),
  counts boolean not null default true,  -- false when the voter owns the song (hidden from UI)
  primary key (user_id, song_id)
);
create table public.ratings (
  user_id uuid not null references public.profiles(id) on delete cascade,
  song_id uuid not null references public.songs(id) on delete cascade,
  rating int check (rating between 1 and 10),
  feedback text check (char_length(feedback) <= 600),
  counts boolean not null default true,
  primary key (user_id, song_id)
);
create table public.setlist_items (
  id uuid primary key default gen_random_uuid(),
  position int not null,
  kind text not null default 'song' check (kind in ('song','piano_solo','guitar_solo','flute_solo','vocal_duet','instrumental_break','instrumental_intro')),
  song_id uuid references public.songs(id) on delete set null,
  vocalist text check (vocalist in ('Vocalist 1','Vocalist 2','Duet')),
  intro boolean not null default false,
  solo text,
  notes text
);

create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select is_admin from profiles where id = auth.uid()), false) $$;

-- signup: profile from metadata, first member is admin, member cap enforced
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare n int; cap int; jc text;
begin
  select count(*) into n from profiles;
  select max_members into cap from settings;
  if n >= cap then raise exception 'BANDROOM is full'; end if;
  select join_code into jc from public.band_auth where id = 1;
  if jc is not null and btrim(jc) <> '' and coalesce(new.raw_user_meta_data->>'join_code', '') <> jc then
    raise exception 'Wrong band code';
  end if;
  insert into profiles(id, display_name, username, is_admin)
  values (new.id, left(trim(new.raw_user_meta_data->>'display_name'),40), lower(new.raw_user_meta_data->>'username'), n = 0);
  -- never retain the code on the account that used it
  update auth.users set raw_user_meta_data = raw_user_meta_data - 'join_code' where id = new.id;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
-- GoTrue rewrites auth.users metadata after insert (auto-confirm, sign-in
-- stamps), which would resurrect the code. Strip it on every metadata update.
create or replace function public.scrub_join_code_meta() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.raw_user_meta_data ? 'join_code' then
    new.raw_user_meta_data := new.raw_user_meta_data - 'join_code';
  end if;
  return new;
end $$;
drop trigger if exists on_auth_user_scrub_code on auth.users;
create trigger on_auth_user_scrub_code before update of raw_user_meta_data on auth.users for each row execute function public.scrub_join_code_meta();


-- RLS: tables locked down, access via policies for own rows and RPCs
alter table settings enable row level security;
alter table profiles enable row level security;
alter table songs enable row level security;
alter table votes enable row level security;
alter table ratings enable row level security;
alter table setlist_items enable row level security;
alter table band_auth enable row level security;  -- no policies: no client reads or writes the join code

create policy settings_read on settings for select to authenticated using (true);
create policy profiles_read on profiles for select to authenticated using (true);  -- names only; no song links
create policy songs_own_read on songs for select to authenticated using (owner = auth.uid());
create policy songs_own_insert on songs for insert to authenticated with check (
  owner = auth.uid()
  and (select submissions_open from settings)
  and (select count(*) from songs s where s.owner = auth.uid()) < 5);
create policy songs_own_update on songs for update to authenticated using (owner = auth.uid() and not (select voting_closed from settings))
  with check (owner = auth.uid());
create policy songs_own_delete on songs for delete to authenticated using (owner = auth.uid() and not (select voting_closed from settings));
create policy votes_own_read on votes for select to authenticated using (user_id = auth.uid());
create policy ratings_own_read on ratings for select to authenticated using (user_id = auth.uid());
-- no insert/update/delete policies on votes, ratings, settings, profiles, setlist_items: writes go through RPCs
-- band_auth has no policies and no grants at all: only security-definer functions touch it
revoke all on votes, ratings, setlist_items, settings, profiles, band_auth from anon, authenticated;
grant select on settings, profiles, votes, ratings to authenticated;
grant select, insert, delete on songs to authenticated;
grant update(title, url) on songs to authenticated;

create or replace function public.login_email(p_username text) returns text language sql security definer set search_path = public, auth as
$$ select u.email from profiles p join auth.users u on u.id = p.id where lower(p.username) = lower(p_username) $$;
grant execute on function public.login_email(text) to anon, authenticated;

create or replace function public.update_profile(p_display text, p_username text) returns void language plpgsql security definer set search_path = public as $$
begin
  update profiles set display_name = left(trim(p_display),40), username = lower(trim(p_username)) where id = auth.uid();
end $$;

-- Anonymous voting feed: no owner column, per-member stable shuffle
create or replace function public.voting_songs() returns table(id uuid, title text, url text, my_points int, my_rating int, my_feedback text)
language plpgsql stable security definer set search_path = public as $$
declare s settings;
begin
  if auth.uid() is null then raise exception 'login required'; end if;
  select * into s from settings;
  if not (s.voting_open or s.voting_closed) then return; end if;
  return query
  select so.id, so.title, so.url, v.points, r.rating, r.feedback
  from songs so
  left join votes v on v.song_id = so.id and v.user_id = auth.uid()
  left join ratings r on r.song_id = so.id and r.user_id = auth.uid()
  order by md5(so.id::text || auth.uid()::text);
end $$;

create or replace function public.cast_vote(p_song uuid, p_points int) returns void language plpgsql security definer set search_path = public as $$
declare s settings; used int; owned boolean; prev int;
begin
  select * into s from settings;
  if not s.voting_open or s.voting_closed then raise exception 'Voting is not open'; end if;
  if p_points < 0 or p_points > 3 then raise exception 'Max 3 points per song'; end if;
  if not exists (select 1 from songs where id = p_song) then raise exception 'Unknown song'; end if;
  select owner = auth.uid() into owned from songs where id = p_song;
  select coalesce(points,0) into prev from votes where user_id = auth.uid() and song_id = p_song;
  select coalesce(sum(points),0) into used from votes where user_id = auth.uid();
  if used - coalesce(prev,0) + p_points > 10 then raise exception 'You only have 10 points'; end if;
  -- own songs are accepted silently but never counted, so the UI cannot reveal ownership
  insert into votes(user_id, song_id, points, counts) values (auth.uid(), p_song, p_points, not owned)
  on conflict (user_id, song_id) do update set points = excluded.points;
end $$;

create or replace function public.rate_song(p_song uuid, p_rating int, p_feedback text) returns void language plpgsql security definer set search_path = public as $$
declare s settings; owned boolean;
begin
  select * into s from settings;
  if not s.voting_open or s.voting_closed then raise exception 'Voting is not open'; end if;
  if p_rating is not null and (p_rating < 1 or p_rating > 10) then raise exception 'Rating 1 to 10'; end if;
  select owner = auth.uid() into owned from songs where id = p_song;
  if owned is null then raise exception 'Unknown song'; end if;
  insert into ratings(user_id, song_id, rating, feedback, counts) values (auth.uid(), p_song, p_rating, nullif(trim(p_feedback),''), not owned)
  on conflict (user_id, song_id) do update set rating = excluded.rating, feedback = excluded.feedback;
end $$;

create or replace function public.my_status() returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'points_used', coalesce((select sum(points) from votes where user_id = auth.uid()),0),
    'songs_scored', (select count(*) from votes where user_id = auth.uid() and points > 0),
    'songs_rated', (select count(*) from ratings where user_id = auth.uid() and rating is not null),
    'songs_submitted', (select count(*) from songs where owner = auth.uid()),
    'total_songs', (select count(*) from songs)) $$;

-- Results: only after voting closes. Band Score = points/(3 x eligible voters) x 60 + avg rating/10 x 40.
-- Eligible voters for a song = registered members minus its own submitter (self-votes never count).
-- Submitter name is shown on results once voting is closed unless the admin hides it.
drop function if exists public.results();
create or replace function public.results() returns table(id uuid, title text, url text, total_points int, max_points int, avg_rating numeric, rating_count int, voting_score numeric, rating_score numeric, band_score numeric, feedback text[], submitter text)
language plpgsql stable security definer set search_path = public as $$
declare s settings; n int;
begin
  select * into s from settings;
  if not s.voting_closed then return; end if;
  select greatest(count(*) - 1, 1) into n from profiles;
  return query
  with b as (
    select so.id, so.title, so.url, so.owner,
      coalesce((select sum(v.points) from votes v where v.song_id = so.id and v.counts),0)::int as pts,
      (select avg(r.rating) from ratings r where r.song_id = so.id and r.counts and r.rating is not null) as av,
      (select count(*) from ratings r where r.song_id = so.id and r.counts and r.rating is not null)::int as rc
    from songs so)
  select b.id, b.title, b.url, b.pts, 3 * n,
    round(b.av,1), b.rc,
    round(least(b.pts::numeric / (3 * n), 1) * 60, 1),
    round(coalesce(b.av,0) / 10 * 40, 1),
    round(least(b.pts::numeric / (3 * n), 1) * 60 + coalesce(b.av,0) / 10 * 40, 1),
    coalesce((select array_agg(r.feedback order by md5(r.feedback || r.user_id::text)) from ratings r where r.song_id = b.id and r.counts and r.feedback is not null), '{}'),
    case when s.reveal_submitters then (select p.display_name from profiles p where p.id = b.owner) end
  from b
  order by 10 desc, 4 desc, 6 desc nulls last, b.title
  limit 50;
end $$;
grant execute on function public.results() to authenticated;

-- Admin
create or replace function public.admin_set(p_patch jsonb) returns void language plpgsql security definer set search_path = public as $$
declare s settings;
begin
  if not is_admin() then raise exception 'Admin only'; end if;
  select * into s from settings;
  if p_patch ? 'submissions_open' then s.submissions_open := (p_patch->>'submissions_open')::bool; end if;
  if p_patch ? 'voting_open' then s.voting_open := (p_patch->>'voting_open')::bool; if s.voting_open then s.voting_closed := false; end if; end if;
  if p_patch ? 'voting_closed' then s.voting_closed := (p_patch->>'voting_closed')::bool; if s.voting_closed then s.voting_open := false; s.submissions_open := false; end if; end if;
  if p_patch ? 'reveal_submitters' then
    if (p_patch->>'reveal_submitters')::bool and not s.voting_closed then raise exception 'Close voting first'; end if;
    s.reveal_submitters := (p_patch->>'reveal_submitters')::bool; end if;
  if p_patch ? 'setlist_published' then s.setlist_published := (p_patch->>'setlist_published')::bool; end if;
  update settings set submissions_open = s.submissions_open, voting_open = s.voting_open, voting_closed = s.voting_closed,
    reveal_submitters = s.reveal_submitters, setlist_published = s.setlist_published where id = 1;
  if p_patch ? 'join_code' then
    update public.band_auth set join_code = nullif(btrim(p_patch->>'join_code'), ''), updated_at = now() where id = 1;
  end if;
end $$;

-- Admin-only status check: is a join code set? The code itself is never returned.
create or replace function public.admin_join_code_set() returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admin only'; end if;
  return exists(select 1 from public.band_auth where id = 1 and join_code is not null and btrim(join_code) <> '');
end $$;

create or replace function public.admin_songs() returns table(id uuid, title text, url text, submitter text)
language plpgsql stable security definer set search_path = public as $$
declare s settings;
begin
  if not is_admin() then raise exception 'Admin only'; end if;
  select * into s from settings;
  return query select so.id, so.title, so.url,
    case when s.voting_closed and s.reveal_submitters then (select display_name from profiles where profiles.id = so.owner) end
  from songs so order by md5(so.id::text);
end $$;

create or replace function public.admin_delete_song(p_song uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admin only'; end if;
  if (select voting_closed from settings) then raise exception 'Voting is closed'; end if;
  delete from songs where id = p_song;
end $$;

-- Participation only while live (no per-song numbers, no per-member choices)
create or replace function public.admin_stats() returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admin only'; end if;
  return json_build_object(
    'members', (select count(*) from profiles),
    'songs', (select count(*) from songs),
    'members_voted', (select count(distinct user_id) from votes where points > 0),
    'members_rated', (select count(distinct user_id) from ratings),
    'points_cast', (select coalesce(sum(points),0) from votes));
end $$;

create or replace function public.setlist_get() returns table(id uuid, "position" int, kind text, song_id uuid, title text, url text, vocalist text, intro boolean, solo text, notes text)
language plpgsql stable security definer set search_path = public as $$
declare s settings;
begin
  select * into s from settings;
  if not (s.setlist_published or is_admin()) then return; end if;
  return query select i.id, i.position, i.kind, i.song_id, so.title, so.url, i.vocalist, i.intro, i.solo, i.notes
  from setlist_items i left join songs so on so.id = i.song_id order by i.position;
end $$;

create or replace function public.setlist_save(p_items jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admin only'; end if;
  if not (select voting_closed from settings) then raise exception 'Close voting first'; end if;
  delete from setlist_items where true;
  insert into setlist_items(position, kind, song_id, vocalist, intro, solo, notes)
  select (e.ord - 1)::int, coalesce(e.v->>'kind','song'), nullif(e.v->>'song_id','')::uuid, nullif(e.v->>'vocalist',''),
         coalesce((e.v->>'intro')::bool,false), nullif(e.v->>'solo',''), nullif(e.v->>'notes','')
  from jsonb_array_elements(p_items) with ordinality as e(v, ord);
end $$;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.handle_new_user() from authenticated;
grant execute on function public.login_email(text) to anon, authenticated;
