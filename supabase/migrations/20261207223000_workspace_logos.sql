-- Workspace logo library, and the usual logo for each handle.
-- A logo belongs to the workspace, so every member can use it.
-- Each logo has a main PNG, plus an optional light PNG and an optional dark PNG.
-- SVG uploads are turned into PNG in the app before they are stored.
-- This bucket accepts PNG only, so an SVG is never kept here.
--
-- A handle may have no logo. When it has one, the corner, size, and margin
-- are the starting placement. Drawing the logo onto a picture is a later
-- change: that step should point at workspace_logos and these files, and
-- should keep this corner as the starting position. A dragged position
-- belongs on the picture version, not on the handle.
--
-- Safe to run more than once. Run the whole file in the Supabase SQL editor.

create table if not exists public.workspace_logos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workspace_logos_name_check check (
    name = btrim(name)
    and char_length(name) between 1 and 80
    and strpos(name, chr(10)) = 0
    and strpos(name, chr(13)) = 0
  )
);

comment on table public.workspace_logos is
  'A named logo shared by everyone in one workspace. Image bytes live in the private workspace-logos bucket, not in this table.';

comment on column public.workspace_logos.name is
  'The name shown on the Handles page, for example Garden mark.';

create unique index if not exists workspace_logos_workspace_lower_name_idx
  on public.workspace_logos (workspace_id, lower(name));

create index if not exists workspace_logos_workspace_created_idx
  on public.workspace_logos (workspace_id, created_at);

create or replace function private.set_workspace_logo_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

revoke all on function private.set_workspace_logo_updated_at() from public, anon, authenticated;

create or replace function private.reject_workspace_logo_move()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.workspace_id is distinct from old.workspace_id then
    raise exception 'A logo stays in the workspace it was added to'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.reject_workspace_logo_move() from public, anon, authenticated;

drop trigger if exists workspace_logos_set_updated_at on public.workspace_logos;
create trigger workspace_logos_set_updated_at
  before update on public.workspace_logos
  for each row
  execute function private.set_workspace_logo_updated_at();

drop trigger if exists workspace_logos_reject_move on public.workspace_logos;
create trigger workspace_logos_reject_move
  before update on public.workspace_logos
  for each row
  execute function private.reject_workspace_logo_move();

alter table public.workspace_logos enable row level security;

drop policy if exists workspace_logos_select_member on public.workspace_logos;
create policy workspace_logos_select_member
  on public.workspace_logos
  for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists workspace_logos_insert_member on public.workspace_logos;
create policy workspace_logos_insert_member
  on public.workspace_logos
  for insert
  to authenticated
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists workspace_logos_update_member on public.workspace_logos;
create policy workspace_logos_update_member
  on public.workspace_logos
  for update
  to authenticated
  using ((select private.is_workspace_member(workspace_id)))
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists workspace_logos_delete_member on public.workspace_logos;
create policy workspace_logos_delete_member
  on public.workspace_logos
  for delete
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

revoke all on table public.workspace_logos from public, anon, authenticated;
grant select, insert, update, delete on table public.workspace_logos to authenticated;

-- One stored PNG per role. main is the file people upload first.
-- light and dark are optional versions for a later contrast choice.
create table if not exists public.workspace_logo_files (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  logo_id uuid not null references public.workspace_logos (id) on delete cascade,
  role text not null,
  path text not null,
  size_bytes integer not null,
  width_px integer not null,
  height_px integer not null,
  created_at timestamptz not null default now(),
  constraint workspace_logo_files_role_check check (role in ('main', 'light', 'dark')),
  constraint workspace_logo_files_logo_role_key unique (logo_id, role),
  constraint workspace_logo_files_path_key unique (path),
  constraint workspace_logo_files_path_check check (
    path = workspace_id::text || '/' || logo_id::text || '/' || role || '.png'
  ),
  constraint workspace_logo_files_size_check check (size_bytes between 1 and 4194304),
  constraint workspace_logo_files_dimensions_check check (
    width_px between 1 and 4096
    and height_px between 1 and 4096
  )
);

comment on table public.workspace_logo_files is
  'A PNG for one logo role: main, light, or dark. The bytes are in the private workspace-logos bucket.';

comment on column public.workspace_logo_files.path is
  'Object path: workspace id, logo id, then main.png, light.png, or dark.png.';

comment on column public.workspace_logo_files.width_px is
  'Pixel width of the stored PNG, after the app has resized it.';

create index if not exists workspace_logo_files_logo_idx
  on public.workspace_logo_files (logo_id);

create or replace function private.workspace_logo_file_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.workspace_logos
    where id = new.logo_id
      and workspace_id = new.workspace_id
  ) then
    raise exception 'A logo file stays with its logo'
      using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (
    new.workspace_id is distinct from old.workspace_id
    or new.logo_id is distinct from old.logo_id
    or new.role is distinct from old.role
    or new.path is distinct from old.path
  ) then
    raise exception 'A logo file cannot be moved'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.workspace_logo_file_guard() from public, anon, authenticated;

drop trigger if exists workspace_logo_files_guard on public.workspace_logo_files;
create trigger workspace_logo_files_guard
  before insert or update on public.workspace_logo_files
  for each row
  execute function private.workspace_logo_file_guard();

alter table public.workspace_logo_files enable row level security;

drop policy if exists workspace_logo_files_select_member on public.workspace_logo_files;
create policy workspace_logo_files_select_member
  on public.workspace_logo_files
  for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists workspace_logo_files_insert_member on public.workspace_logo_files;
create policy workspace_logo_files_insert_member
  on public.workspace_logo_files
  for insert
  to authenticated
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists workspace_logo_files_update_member on public.workspace_logo_files;
create policy workspace_logo_files_update_member
  on public.workspace_logo_files
  for update
  to authenticated
  using ((select private.is_workspace_member(workspace_id)))
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists workspace_logo_files_delete_member on public.workspace_logo_files;
create policy workspace_logo_files_delete_member
  on public.workspace_logo_files
  for delete
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

revoke all on table public.workspace_logo_files from public, anon, authenticated;
grant select, insert, update, delete on table public.workspace_logo_files to authenticated;

-- Private bucket. Path shape: <workspace_id>/<logo_id>/<role>.png
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'workspace-logos',
  'workspace-logos',
  false,
  4194304,
  array['image/png']::text[]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function private.workspace_logo_workspace_id(object_name text)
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

revoke all on function private.workspace_logo_workspace_id(text) from public, anon, authenticated, service_role;
grant execute on function private.workspace_logo_workspace_id(text) to authenticated, service_role;

-- The caller's logo policies apply, so another workspace's logo does not match.
create or replace function private.workspace_logo_object_ok(object_name text)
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
      and pg_catalog.split_part(object_name, '/', 3) in ('main.png', 'light.png', 'dark.png')
      and exists (
        select 1
        from public.workspace_logos
        where id = ((storage.foldername(object_name))[2])::uuid
          and workspace_id = ((storage.foldername(object_name))[1])::uuid
      )
  end;
$$;

revoke all on function private.workspace_logo_object_ok(text) from public, anon, authenticated, service_role;
grant execute on function private.workspace_logo_object_ok(text) to authenticated, service_role;

drop policy if exists workspace_logos_objects_select on storage.objects;
create policy workspace_logos_objects_select
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'workspace-logos'
    and (select private.is_workspace_member(private.workspace_logo_workspace_id(name)))
    and (select private.workspace_logo_object_ok(name))
  );

drop policy if exists workspace_logos_objects_insert on storage.objects;
create policy workspace_logos_objects_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'workspace-logos'
    and (select private.is_workspace_member(private.workspace_logo_workspace_id(name)))
    and (select private.workspace_logo_object_ok(name))
  );

drop policy if exists workspace_logos_objects_update on storage.objects;
create policy workspace_logos_objects_update
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'workspace-logos'
    and (select private.is_workspace_member(private.workspace_logo_workspace_id(name)))
    and (select private.workspace_logo_object_ok(name))
  )
  with check (
    bucket_id = 'workspace-logos'
    and (select private.is_workspace_member(private.workspace_logo_workspace_id(name)))
    and (select private.workspace_logo_object_ok(name))
  );

drop policy if exists workspace_logos_objects_delete on storage.objects;
create policy workspace_logos_objects_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'workspace-logos'
    and (select private.is_workspace_member(private.workspace_logo_workspace_id(name)))
    and (select private.workspace_logo_object_ok(name))
  );

-- Usual logo for a handle. Null means this handle has no logo.
-- Corner, size, and margin stay even when no logo is chosen, so the
-- starting placement is ready when someone picks one.
alter table public.handles
  add column if not exists default_logo_id uuid references public.workspace_logos (id) on delete set null;

alter table public.handles
  add column if not exists logo_corner text not null default 'bottom-right';

alter table public.handles
  add column if not exists logo_size_percent numeric(5, 2) not null default 12;

alter table public.handles
  add column if not exists logo_margin_percent numeric(5, 2) not null default 3;

comment on column public.handles.default_logo_id is
  'Optional usual logo from this workspace. Empty when the handle has no logo. Deleting the logo clears this.';

comment on column public.handles.logo_corner is
  'Starting corner for the usual logo: top-left, top-right, bottom-left, or bottom-right.';

comment on column public.handles.logo_size_percent is
  'Usual logo width as a percent of the picture width. About 12 unless changed.';

comment on column public.handles.logo_margin_percent is
  'Gap between the usual logo and the picture edge, as a percent of the picture width.';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'handles_logo_corner_check') then
    alter table public.handles
      add constraint handles_logo_corner_check
      check (logo_corner in ('top-left', 'top-right', 'bottom-left', 'bottom-right'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'handles_logo_size_percent_check') then
    alter table public.handles
      add constraint handles_logo_size_percent_check
      check (logo_size_percent between 4 and 40);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'handles_logo_margin_percent_check') then
    alter table public.handles
      add constraint handles_logo_margin_percent_check
      check (logo_margin_percent between 0 and 15);
  end if;
end
$$;

create index if not exists handles_default_logo_idx
  on public.handles (default_logo_id)
  where default_logo_id is not null;

create or replace function private.handle_default_logo_same_workspace()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.default_logo_id is not null and not exists (
    select 1
    from public.workspace_logos
    where id = new.default_logo_id
      and workspace_id = new.workspace_id
  ) then
    raise exception 'A handle can only use a logo from its own workspace'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.handle_default_logo_same_workspace() from public, anon, authenticated;

drop trigger if exists handles_default_logo_same_workspace on public.handles;
create trigger handles_default_logo_same_workspace
  before insert or update on public.handles
  for each row
  execute function private.handle_default_logo_same_workspace();

-- Clearing the handle is done here as well as by the foreign key, so a
-- member delete still clears the choice even if row security would hide the
-- handle update from the person who deleted the logo.
create or replace function private.clear_handle_default_logo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.handles
  set default_logo_id = null
  where default_logo_id = old.id;
  return old;
end;
$$;

revoke all on function private.clear_handle_default_logo() from public, anon, authenticated;

drop trigger if exists workspace_logos_clear_handle_default on public.workspace_logos;
create trigger workspace_logos_clear_handle_default
  before delete on public.workspace_logos
  for each row
  execute function private.clear_handle_default_logo();
