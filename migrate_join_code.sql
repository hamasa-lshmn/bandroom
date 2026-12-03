-- Join-code gate, hardened:
--  * the code lives in public.band_auth, a table no client can read or write
--    (RLS enabled with no policies, and all grants revoked; only the
--     security-definer functions below touch it)
--  * the code a member types at signup is scrubbed from their retained
--    auth metadata, so it is never stored on their account
--  * the admin panel sets it through admin_set and can only see whether
--    one is set (admin_join_code_set), never read it back

create table if not exists public.band_auth (
  id smallint primary key default 1 check (id = 1),
  join_code text,
  updated_at timestamptz not null default now()
);

insert into public.band_auth (id, join_code)
select 1, nullif(btrim(join_code), '') from public.settings where id = 1
on conflict (id) do nothing;

alter table public.band_auth enable row level security;
revoke all on public.band_auth from anon, authenticated;

alter table public.settings drop column if exists join_code;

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
