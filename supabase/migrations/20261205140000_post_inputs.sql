-- What's on your mind: one open capture per workspace, plus the optional
-- photos and links added on that screen. Photos live in a private Storage
-- bucket. Postgres keeps the link, the file name, and the size, never the
-- bytes. A link is marked unreadable only when we already know the site
-- blocks automated reading (Instagram, TikTok, Facebook, X, Threads).
-- Articles are stored with link_readable null until a later step fetches them.
-- Safe to run more than once.
-- Limits match src/lib/post-inputs.ts: note 2000 characters, link 2000
-- characters, 8 photos, 8 links, each photo at most 4 MB (4194304 bytes).

create table if not exists public.post_inputs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  note text not null default '',
  status text not null default 'open',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint post_inputs_note_length check (char_length(note) <= 2000),
  constraint post_inputs_status_check check (status = 'open')
);

comment on table public.post_inputs is
  'The open "What''s on your mind?" capture for one workspace. One open row per workspace until a later step starts another post.';

comment on column public.post_inputs.note is
  'Optional free-text note. Empty is allowed. At most 2000 characters.';

comment on column public.post_inputs.status is
  'Only "open" for now. The unique index below allows a later status without a second open capture.';

-- One open capture per workspace. Later statuses can exist beside it.
create unique index if not exists post_inputs_one_open_per_workspace
  on public.post_inputs (workspace_id)
  where status = 'open';

create or replace function private.set_post_input_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

revoke all on function private.set_post_input_updated_at() from public, anon, authenticated;

create or replace function private.reject_post_input_workspace_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.workspace_id is distinct from old.workspace_id then
    raise exception 'A post stays in the workspace it was started in'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.reject_post_input_workspace_change() from public, anon, authenticated;

drop trigger if exists post_inputs_set_updated_at on public.post_inputs;
create trigger post_inputs_set_updated_at
  before update on public.post_inputs
  for each row
  execute function private.set_post_input_updated_at();

drop trigger if exists post_inputs_reject_workspace_change on public.post_inputs;
create trigger post_inputs_reject_workspace_change
  before update on public.post_inputs
  for each row
  execute function private.reject_post_input_workspace_change();

alter table public.post_inputs enable row level security;

drop policy if exists post_inputs_select_member on public.post_inputs;
create policy post_inputs_select_member
  on public.post_inputs
  for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_inputs_insert_member on public.post_inputs;
create policy post_inputs_insert_member
  on public.post_inputs
  for insert
  to authenticated
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_inputs_update_member on public.post_inputs;
create policy post_inputs_update_member
  on public.post_inputs
  for update
  to authenticated
  using ((select private.is_workspace_member(workspace_id)))
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_inputs_delete_member on public.post_inputs;
create policy post_inputs_delete_member
  on public.post_inputs
  for delete
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

revoke all on table public.post_inputs from public, anon, authenticated;
grant select, insert, update, delete on table public.post_inputs to authenticated;

-- Private bucket. Path shape: <workspace_id>/<post_input_id>/<file>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'post-inspiration-images',
  'post-inspiration-images',
  false,
  4194304,
  array['image/png', 'image/jpeg', 'image/webp']::text[]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function private.post_inspiration_workspace_id(object_name text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
declare
  workspace_text text;
begin
  if object_name is null then
    return null;
  end if;
  workspace_text := (storage.foldername(object_name))[1];
  if workspace_text is null
     or workspace_text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  return workspace_text::uuid;
end;
$$;

revoke all on function private.post_inspiration_workspace_id(text) from public, anon, authenticated, service_role;
grant execute on function private.post_inspiration_workspace_id(text) to authenticated, service_role;

-- The caller's post_inputs policy applies, so another workspace's row does not match.
create or replace function private.post_inspiration_object_ok(object_name text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select case
    when object_name is null then false
    else
    pg_catalog.array_length(pg_catalog.string_to_array(object_name, '/'), 1) = 3
    and (storage.foldername(object_name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and (storage.foldername(object_name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and pg_catalog.split_part(object_name, '/', 3) ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$'
    and pg_catalog.strpos(pg_catalog.split_part(object_name, '/', 3), '..') = 0
    and exists (
      select 1
      from public.post_inputs
      where id = ((storage.foldername(object_name))[2])::uuid
        and workspace_id = ((storage.foldername(object_name))[1])::uuid
    )
  end;
$$;

revoke all on function private.post_inspiration_object_ok(text) from public, anon, authenticated, service_role;
grant execute on function private.post_inspiration_object_ok(text) to authenticated, service_role;

drop policy if exists post_inspiration_images_objects_select on storage.objects;
create policy post_inspiration_images_objects_select
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'post-inspiration-images'
    and (select private.is_workspace_member(private.post_inspiration_workspace_id(name)))
    and (select private.post_inspiration_object_ok(name))
  );

drop policy if exists post_inspiration_images_objects_insert on storage.objects;
create policy post_inspiration_images_objects_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'post-inspiration-images'
    and (select private.is_workspace_member(private.post_inspiration_workspace_id(name)))
    and (select private.post_inspiration_object_ok(name))
  );

drop policy if exists post_inspiration_images_objects_update on storage.objects;
create policy post_inspiration_images_objects_update
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'post-inspiration-images'
    and (select private.is_workspace_member(private.post_inspiration_workspace_id(name)))
    and (select private.post_inspiration_object_ok(name))
  )
  with check (
    bucket_id = 'post-inspiration-images'
    and (select private.is_workspace_member(private.post_inspiration_workspace_id(name)))
    and (select private.post_inspiration_object_ok(name))
  );

drop policy if exists post_inspiration_images_objects_delete on storage.objects;
create policy post_inspiration_images_objects_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'post-inspiration-images'
    and (select private.is_workspace_member(private.post_inspiration_workspace_id(name)))
    and (select private.post_inspiration_object_ok(name))
  );

create table if not exists public.post_inspirations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  post_input_id uuid not null references public.post_inputs (id) on delete cascade,
  kind text not null,
  path text,
  size_bytes integer,
  content_type text,
  file_name text,
  link_url text,
  link_readable boolean,
  created_at timestamptz not null default now(),
  constraint post_inspirations_path_key unique (path),
  constraint post_inspirations_kind_check check (kind in ('image', 'link')),
  constraint post_inspirations_image_check check (
    kind <> 'image'
    or (
      path is not null
      and size_bytes between 1 and 4194304
      and content_type in ('image/png', 'image/jpeg', 'image/webp')
      and file_name is not null
      and char_length(file_name) between 1 and 120
      and file_name = btrim(file_name)
      and strpos(file_name, chr(10)) = 0
      and strpos(file_name, chr(13)) = 0
      and strpos(file_name, '/') = 0
      and strpos(file_name, chr(92)) = 0
      and link_url is null
      and link_readable is null
      and path = workspace_id::text || '/' || post_input_id::text || '/' || split_part(path, '/', 3)
      and split_part(path, '/', 4) = ''
      and split_part(path, '/', 3) ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$'
      and strpos(split_part(path, '/', 3), '..') = 0
    )
  ),
  constraint post_inspirations_link_check check (
    kind <> 'link'
    or (
      link_url is not null
      and link_url = btrim(link_url)
      and char_length(link_url) between 8 and 2000
      and link_url ~ '^https?://'
      and (link_readable is null or link_readable = false)
      and path is null
      and size_bytes is null
      and content_type is null
      and file_name is null
    )
  )
);

comment on table public.post_inspirations is
  'A photo or a link attached to the open "What''s on your mind?" capture. Image bytes stay in the private post-inspiration-images bucket.';

comment on column public.post_inspirations.link_readable is
  'False when the link is a social site we will not try to read. Null means not checked yet. True is refused until a later step actually reads a page.';

comment on column public.post_inspirations.path is
  'Object path inside the private bucket: workspace id, post input id, then the file name.';

comment on column public.post_inspirations.size_bytes is
  'File size in bytes. At most 4 MB, matching the bucket limit and the Vercel request cap.';

create index if not exists post_inspirations_input_idx
  on public.post_inspirations (post_input_id, created_at);

create or replace function private.guard_post_inspiration()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  existing integer;
begin
  if tg_op = 'UPDATE' and (
    new.workspace_id is distinct from old.workspace_id
    or new.post_input_id is distinct from old.post_input_id
    or new.kind is distinct from old.kind
    or new.path is distinct from old.path
    or new.link_url is distinct from old.link_url
  ) then
    raise exception 'An inspiration item cannot be moved'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.post_inputs
    where id = new.post_input_id
      and workspace_id = new.workspace_id
      and status = 'open'
  ) then
    raise exception 'An inspiration belongs to an open post in the same workspace'
      using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    select count(*)::integer into existing
    from public.post_inspirations
    where post_input_id = new.post_input_id
      and kind = new.kind;
    if new.kind = 'image' and existing >= 8 then
      raise exception 'You can add up to 8 photos or screenshots.'
        using errcode = '23514';
    end if;
    if new.kind = 'link' and existing >= 8 then
      raise exception 'You can add up to 8 links.'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.guard_post_inspiration() from public, anon, authenticated;

drop trigger if exists post_inspirations_guard on public.post_inspirations;
create trigger post_inspirations_guard
  before insert or update on public.post_inspirations
  for each row
  execute function private.guard_post_inspiration();

alter table public.post_inspirations enable row level security;

drop policy if exists post_inspirations_select_member on public.post_inspirations;
create policy post_inspirations_select_member
  on public.post_inspirations
  for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_inspirations_insert_member on public.post_inspirations;
create policy post_inspirations_insert_member
  on public.post_inspirations
  for insert
  to authenticated
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_inspirations_delete_member on public.post_inspirations;
create policy post_inspirations_delete_member
  on public.post_inspirations
  for delete
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

revoke all on table public.post_inspirations from public, anon, authenticated;
grant select, insert, delete on table public.post_inspirations to authenticated;
