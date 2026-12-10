-- SignalForge - cloud sync (Supabase / Postgres)
--
-- Run this once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- It is safe to run again (after an update to this file, for example).
--
-- Design
--   * The app is local-first: every browser keeps its own full copy (IndexedDB) and
--     works offline. The cloud is the shared copy that keeps computers and team
--     members in step.
--   * projects: one row per project, the whole project as JSON. `version` goes up
--     by one on every save. A save names the version it started from; if someone
--     else saved in between, the save is refused with the current copy, and the
--     app combines both sets of changes (packages/core/src/project/merge.ts) and
--     tries again. Nobody's changes are silently overwritten.
--   * project_members: who can open a project. The person who first uploads it is
--     the owner; others join with an invite link the owner makes.
--   * library: each person's own researched / custom device models.
--   * Storage bucket "uploads": photos and PDFs, under p/<project id>/... (visible
--     to the project's members) or u/<user id>/... (library only, private).
--   * Row Level Security on everything: a signed-in person only ever sees their
--     own library and the projects they are a member of. All writes go through
--     the functions below, which check membership themselves.

-- ------------------------------------------------------------------ tables

create table if not exists public.projects (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{3,64}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null default '',
  data jsonb not null,
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  deleted_at timestamptz
);

create table if not exists public.project_members (
  project_id text not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'editor' check (role in ('owner', 'editor')),
  email text,
  display_name text,
  added_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index if not exists project_members_user on public.project_members (user_id);

create table if not exists public.project_invites (
  token text primary key,
  project_id text not null references public.projects(id) on delete cascade,
  created_by uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days'
);
create index if not exists project_invites_project on public.project_invites (project_id);

create sequence if not exists public.library_seq;
create table if not exists public.library (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  data jsonb,
  client_updated_at timestamptz not null,
  deleted boolean not null default false,
  server_seq bigint not null default nextval('public.library_seq'),
  primary key (user_id, id)
);
create index if not exists library_user_seq on public.library (user_id, server_seq);

-- ------------------------------------------------------------------ helpers

create or replace function public.sf_is_member(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from project_members where project_id = p and user_id = auth.uid())
$$;

create or replace function public.sf_is_owner(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from project_members where project_id = p and user_id = auth.uid() and role = 'owner')
$$;

-- Name and email shown to the rest of the team (from the Google sign-in).
create or replace function public.sf_me() returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'email', auth.jwt() ->> 'email',
    'name', coalesce(auth.jwt() -> 'user_metadata' ->> 'full_name', auth.jwt() -> 'user_metadata' ->> 'name', auth.jwt() ->> 'email'))
$$;

-- ------------------------------------------------------------------ row level security (reading)

alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.project_invites enable row level security;
alter table public.library enable row level security;

drop policy if exists "members read projects" on public.projects;
create policy "members read projects" on public.projects for select to authenticated
  using (public.sf_is_member(id));

drop policy if exists "members read members" on public.project_members;
create policy "members read members" on public.project_members for select to authenticated
  using (public.sf_is_member(project_id));

drop policy if exists "owners read invites" on public.project_invites;
create policy "owners read invites" on public.project_invites for select to authenticated
  using (public.sf_is_owner(project_id));

drop policy if exists "own library" on public.library;
create policy "own library" on public.library for select to authenticated
  using (user_id = auth.uid());

-- ------------------------------------------------------------------ writing (functions only)

-- Save a project. p_base is the version this computer started from (0 = new).
-- Returns {ok:true, version} or {ok:false, reason:'conflict', version, data} /
-- {ok:false, reason:'forbidden' | 'deleted'}.
create or replace function public.save_project(p_id text, p_data jsonb, p_base bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  r projects%rowtype;
  me jsonb := sf_me();
begin
  if uid is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if octet_length(p_data::text) > 10 * 1024 * 1024 then
    raise exception 'This project is too big to sync (over 10 MB).' using errcode = '54000';
  end if;
  select * into r from projects where id = p_id for update;
  if not found then
    if (select count(*) from projects where owner_id = uid) >= 500 then
      raise exception 'You have reached the limit of 500 synced projects.' using errcode = '54000';
    end if;
    insert into projects (id, owner_id, name, data, updated_by)
    values (p_id, uid, left(coalesce(p_data ->> 'name', ''), 200), p_data, uid);
    insert into project_members (project_id, user_id, role, email, display_name)
    values (p_id, uid, 'owner', me ->> 'email', me ->> 'name');
    return jsonb_build_object('ok', true, 'version', 1);
  end if;
  if not exists (select 1 from project_members where project_id = p_id and user_id = uid) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if r.deleted_at is not null and r.owner_id <> uid then
    return jsonb_build_object('ok', false, 'reason', 'deleted');
  end if;
  if r.version <> p_base then
    return jsonb_build_object('ok', false, 'reason', 'conflict', 'version', r.version, 'data', r.data, 'deleted', r.deleted_at is not null);
  end if;
  update projects
     set data = p_data, name = left(coalesce(p_data ->> 'name', ''), 200), version = r.version + 1,
         updated_at = now(), updated_by = uid, deleted_at = null
   where id = p_id;
  update project_members set email = me ->> 'email', display_name = me ->> 'name'
   where project_id = p_id and user_id = uid and email is distinct from me ->> 'email';
  return jsonb_build_object('ok', true, 'version', r.version + 1);
end $$;

-- The owner deletes a project for everyone (it can be restored for 30 days from
-- the owner's "Recently deleted"); anyone else leaves it.
create or replace function public.delete_project(p_id text) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if sf_is_owner(p_id) then
    update projects set deleted_at = now(), version = version + 1, updated_at = now(), updated_by = uid where id = p_id;
    delete from project_invites where project_id = p_id;
    return 'deleted';
  end if;
  delete from project_members where project_id = p_id and user_id = uid;
  return 'left';
end $$;

-- A link anyone on the team can use to join, valid for 14 days.
create or replace function public.create_invite(p_id text) returns text
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if not sf_is_owner(p_id) then raise exception 'Only the project''s owner can invite people.' using errcode = '42501'; end if;
  delete from project_invites where project_id = p_id and expires_at < now();
  if (select count(*) from project_invites where project_id = p_id) >= 20 then
    raise exception 'Too many invite links. Cancel the old ones first.' using errcode = '54000';
  end if;
  t := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into project_invites (token, project_id, created_by) values (t, p_id, auth.uid());
  return t;
end $$;

create or replace function public.accept_invite(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  i project_invites%rowtype;
  me jsonb := sf_me();
begin
  if uid is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  select * into i from project_invites where token = p_token and expires_at > now();
  if not found or exists (select 1 from projects where id = i.project_id and deleted_at is not null) then
    raise exception 'This invite link has expired or was cancelled. Ask for a new one.' using errcode = 'P0002';
  end if;
  insert into project_members (project_id, user_id, role, email, display_name)
  values (i.project_id, uid, 'editor', me ->> 'email', me ->> 'name')
  on conflict (project_id, user_id) do nothing;
  return jsonb_build_object('project_id', i.project_id, 'name', (select name from projects where id = i.project_id));
end $$;

create or replace function public.revoke_invites(p_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not sf_is_owner(p_id) then raise exception 'Only the project''s owner can do that.' using errcode = '42501'; end if;
  delete from project_invites where project_id = p_id;
end $$;

create or replace function public.remove_member(p_id text, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not sf_is_owner(p_id) then raise exception 'Only the project''s owner can remove people.' using errcode = '42501'; end if;
  delete from project_members where project_id = p_id and user_id = p_user and role <> 'owner';
end $$;

-- Save library models (last change wins, by the time it was made on the computer).
create or replace function public.push_library(p_rows jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  r jsonb;
  n integer := 0;
begin
  if uid is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if jsonb_array_length(p_rows) > 200 then raise exception 'Too many at once' using errcode = '54000'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    if octet_length(coalesce(r -> 'data', 'null'::jsonb)::text) > 1024 * 1024 then continue; end if;
    if not exists (select 1 from library where user_id = uid and id = r ->> 'id')
       and (select count(*) from library where user_id = uid) >= 5000 then
      raise exception 'Your device library is full (5000 models).' using errcode = '54000';
    end if;
    insert into library (user_id, id, data, client_updated_at, deleted)
    values (uid, r ->> 'id', r -> 'data', (r ->> 'updated_at')::timestamptz, coalesce((r ->> 'deleted')::boolean, false))
    on conflict (user_id, id) do update
      set data = excluded.data, client_updated_at = excluded.client_updated_at, deleted = excluded.deleted,
          server_seq = nextval('public.library_seq')
      where library.client_updated_at < excluded.client_updated_at;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ------------------------------------------------------------------ permissions

grant usage on schema public to authenticated;
revoke all on public.projects, public.project_members, public.project_invites, public.library from anon, public;
revoke insert, update, delete, truncate on public.projects, public.project_members, public.project_invites, public.library from authenticated;
grant select on public.projects, public.project_members, public.project_invites, public.library to authenticated;
revoke all on sequence public.library_seq from anon, authenticated, public;

revoke all on function public.sf_is_member(text), public.sf_is_owner(text), public.sf_me(),
  public.save_project(text, jsonb, bigint), public.delete_project(text), public.create_invite(text),
  public.accept_invite(text), public.revoke_invites(text), public.remove_member(text, uuid), public.push_library(jsonb)
  from public, anon;
grant execute on function public.sf_is_member(text), public.sf_is_owner(text), public.sf_me(),
  public.save_project(text, jsonb, bigint), public.delete_project(text), public.create_invite(text),
  public.accept_invite(text), public.revoke_invites(text), public.remove_member(text, uuid), public.push_library(jsonb)
  to authenticated;

-- ------------------------------------------------------------------ live updates

-- Open computers hear about changes within a second or two (Supabase Realtime).
-- Row Level Security still applies: nobody hears about projects they are not in.
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['projects', 'project_members'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

-- ------------------------------------------------------------------ photos and PDFs

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('uploads', 'uploads', false, 26214400, array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.sf_can_use_upload(object_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select case (storage.foldername(object_name))[1]
    when 'p' then sf_is_member((storage.foldername(object_name))[2])
    when 'u' then (storage.foldername(object_name))[2] = auth.uid()::text
    else false
  end
$$;
revoke all on function public.sf_can_use_upload(text) from public, anon;
grant execute on function public.sf_can_use_upload(text) to authenticated;

drop policy if exists "signalforge uploads read" on storage.objects;
create policy "signalforge uploads read" on storage.objects for select to authenticated
  using (bucket_id = 'uploads' and public.sf_can_use_upload(name));

drop policy if exists "signalforge uploads add" on storage.objects;
create policy "signalforge uploads add" on storage.objects for insert to authenticated
  with check (bucket_id = 'uploads' and public.sf_can_use_upload(name));
