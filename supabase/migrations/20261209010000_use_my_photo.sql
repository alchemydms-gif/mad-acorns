-- Use my photo as the picture.
-- A photo post stores the picture source on the draft, and keeps the untouched
-- original in a private bucket so a later step can go back to it.
-- The first picture still lives on post_drafts. Later pictures live on
-- post_draft_pictures. source defaults to 'ai', which is every picture made
-- before this file. The current app ignores the new columns.
-- Does not remove or rename anything. Safe to run more than once.

alter table public.post_drafts
  add column if not exists picture_source text not null default 'ai';

alter table public.post_drafts
  add column if not exists original_bucket text;

alter table public.post_drafts
  add column if not exists original_image_path text;

alter table public.post_draft_pictures
  add column if not exists picture_source text not null default 'ai';

alter table public.post_draft_pictures
  add column if not exists original_bucket text;

alter table public.post_draft_pictures
  add column if not exists original_image_path text;

comment on column public.post_drafts.picture_source is
  'ai: the picture model made this version. user_photo: the owner''s photo is the picture. No picture model call and no picture cost.';

comment on column public.post_drafts.original_bucket is
  'Bucket that holds the untouched original for a user photo. Null on an AI picture. post-inspiration-images means the stored reference file is the original.';

comment on column public.post_drafts.original_image_path is
  'Path of the untouched original inside original_bucket. Null on an AI picture.';

comment on column public.post_draft_pictures.picture_source is
  'ai or user_photo, same meaning as post_drafts.picture_source. A later AI edit of a photo is still ai.';

comment on column public.post_draft_pictures.original_bucket is
  'Bucket of the untouched original for this later picture, when it came from a photo.';

comment on column public.post_draft_pictures.original_image_path is
  'Path of the untouched original for this later picture.';

alter table public.post_drafts drop constraint if exists post_drafts_picture_source_check;

alter table public.post_drafts
  add constraint post_drafts_picture_source_check
  check (picture_source in ('ai', 'user_photo'));

alter table public.post_draft_pictures drop constraint if exists post_draft_pictures_picture_source_check;

alter table public.post_draft_pictures
  add constraint post_draft_pictures_picture_source_check
  check (picture_source in ('ai', 'user_photo'));

alter table public.post_drafts drop constraint if exists post_drafts_original_check;

alter table public.post_drafts
  add constraint post_drafts_original_check
  check (
    (
      original_bucket is null
      and original_image_path is null
    )
    or (
      original_bucket in ('post-photo-originals', 'post-inspiration-images')
      and original_image_path ~ ('^' || workspace_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9][A-Za-z0-9._-]{0,119}$')
      and strpos(original_image_path, '..') = 0
    )
  );

alter table public.post_draft_pictures drop constraint if exists post_draft_pictures_original_check;

alter table public.post_draft_pictures
  add constraint post_draft_pictures_original_check
  check (
    (
      original_bucket is null
      and original_image_path is null
    )
    or (
      original_bucket in ('post-photo-originals', 'post-inspiration-images')
      and original_image_path ~ ('^' || workspace_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9][A-Za-z0-9._-]{0,119}$')
      and strpos(original_image_path, '..') = 0
    )
  );

-- The clean file still cannot change. Source and the original pointer are set
-- on insert and stay. The old app updates alt text and the logo fields only,
-- so those writes still pass.
create or replace function private.guard_post_draft_picture()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id
      or new.workspace_id is distinct from old.workspace_id
      or new.post_draft_id is distinct from old.post_draft_id
      or new.image_path is distinct from old.image_path
      or new.image_content_type is distinct from old.image_content_type
      or new.created_at is distinct from old.created_at
      or new.picture_source is distinct from old.picture_source
      or new.original_bucket is distinct from old.original_bucket
      or new.original_image_path is distinct from old.original_image_path
    then
      raise exception 'A redone picture is kept, not changed'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.picture_source is null or new.picture_source not in ('ai', 'user_photo') then
    raise exception 'A picture source is ai or user_photo'
      using errcode = '23514';
  end if;

  if not exists (
    select 1
    from public.post_drafts
    where id = new.post_draft_id
      and workspace_id = new.workspace_id
  ) then
    raise exception 'A picture redo belongs to a draft in the same workspace'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_post_draft_picture() from public, anon, authenticated;

comment on function private.guard_post_draft_picture() is
  'The clean file, the picture source, and the original pointer stay. A member may update the alt text, the stale flag, the call list, the finished path, the logo placement, and the overlay failure flag.';

-- Private originals. 25 MB. The shrunk JPEG used as the picture stays under the
-- existing 4 MB photo cap and is copied into post-draft-images when the post is made.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'post-photo-originals',
  'post-photo-originals',
  false,
  26214400,
  array['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif']::text[]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.post_photo_originals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  post_input_id uuid not null references public.post_inputs (id) on delete cascade,
  path text not null,
  content_type text not null,
  size_bytes integer not null,
  file_name text not null,
  created_at timestamptz not null default now(),
  constraint post_photo_originals_path_key unique (path),
  constraint post_photo_originals_type_check check (
    content_type in ('image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif')
  ),
  constraint post_photo_originals_size_check check (size_bytes between 1 and 26214400),
  constraint post_photo_originals_name_check check (
    char_length(file_name) between 1 and 120
    and file_name = btrim(file_name)
    and strpos(file_name, chr(10)) = 0
    and strpos(file_name, chr(13)) = 0
    and strpos(file_name, '/') = 0
  ),
  constraint post_photo_originals_path_check check (
    path = workspace_id::text || '/' || post_input_id::text || '/' || split_part(path, '/', 3)
    and split_part(path, '/', 4) = ''
    and split_part(path, '/', 3) ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$'
    and strpos(split_part(path, '/', 3), '..') = 0
  )
);

comment on table public.post_photo_originals is
  'The untouched file for a photo used as the picture. Bytes stay in the private post-photo-originals bucket. A reference photo uses its stored file instead and has no row here.';

create index if not exists post_photo_originals_workspace_idx
  on public.post_photo_originals (workspace_id, created_at desc);

create or replace function private.guard_post_photo_original()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'An original photo is kept, not changed'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.post_inputs
    where id = new.post_input_id
      and workspace_id = new.workspace_id
  ) then
    raise exception 'An original photo belongs to a capture in the same workspace'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_post_photo_original() from public, anon, authenticated;

drop trigger if exists post_photo_originals_guard on public.post_photo_originals;

create trigger post_photo_originals_guard
  before insert or update on public.post_photo_originals
  for each row
  execute function private.guard_post_photo_original();

alter table public.post_photo_originals enable row level security;

drop policy if exists post_photo_originals_select_member on public.post_photo_originals;

create policy post_photo_originals_select_member
  on public.post_photo_originals
  for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_photo_originals_insert_member on public.post_photo_originals;

create policy post_photo_originals_insert_member
  on public.post_photo_originals
  for insert
  to authenticated
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_photo_originals_delete_member on public.post_photo_originals;

create policy post_photo_originals_delete_member
  on public.post_photo_originals
  for delete
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

revoke all on table public.post_photo_originals from public, anon, authenticated;

grant select, insert, delete on table public.post_photo_originals to authenticated;

create or replace function private.post_photo_original_workspace_id(object_name text)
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

revoke all on function private.post_photo_original_workspace_id(text) from public, anon, authenticated, service_role;

grant execute on function private.post_photo_original_workspace_id(text) to authenticated, service_role;

create or replace function private.post_photo_original_object_ok(object_name text)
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

revoke all on function private.post_photo_original_object_ok(text) from public, anon, authenticated, service_role;

grant execute on function private.post_photo_original_object_ok(text) to authenticated, service_role;

drop policy if exists post_photo_originals_objects_select on storage.objects;

create policy post_photo_originals_objects_select
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'post-photo-originals'
    and (select private.is_workspace_member(private.post_photo_original_workspace_id(name)))
    and (select private.post_photo_original_object_ok(name))
  );

drop policy if exists post_photo_originals_objects_insert on storage.objects;

create policy post_photo_originals_objects_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'post-photo-originals'
    and (select private.is_workspace_member(private.post_photo_original_workspace_id(name)))
    and (select private.post_photo_original_object_ok(name))
  );

drop policy if exists post_photo_originals_objects_delete on storage.objects;

create policy post_photo_originals_objects_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'post-photo-originals'
    and (select private.is_workspace_member(private.post_photo_original_workspace_id(name)))
    and (select private.post_photo_original_object_ok(name))
  );
