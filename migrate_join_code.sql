-- BANDROOM join code: one shared band code the admin sets; required on signup when set.
alter table public.settings add column if not exists join_code text;

-- signup: profile from metadata, first member is admin, member cap + join code enforced
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare n int; cap int; jc text;
begin
  select count(*) into n from profiles;
  select max_members into cap from settings;
  if n >= cap then raise exception 'BANDROOM is full'; end if;
  select join_code into jc from settings;
  if jc is not null and btrim(jc) <> '' and coalesce(new.raw_user_meta_data->>'join_code', '') <> jc then
    raise exception 'Wrong band code';
  end if;
  insert into profiles(id, display_name, username, is_admin)
  values (new.id, left(trim(new.raw_user_meta_data->>'display_name'),40), lower(new.raw_user_meta_data->>'username'), n = 0);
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
  if p_patch ? 'join_code' then s.join_code := nullif(btrim(p_patch->>'join_code'), ''); end if;
  update settings set submissions_open = s.submissions_open, voting_open = s.voting_open, voting_closed = s.voting_closed,
    reveal_submitters = s.reveal_submitters, setlist_published = s.setlist_published, join_code = s.join_code where id = 1;
end $$;
