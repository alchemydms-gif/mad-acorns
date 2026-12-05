-- A redo keeps the earlier caption or picture and adds another one.
-- The review screen shows the latest caption for each handle, and the latest picture.
-- A new picture is a new file in the private post-draft-images bucket.
-- Does not remove rows or files. Safe to run more than once.

create table if not exists public.post_draft_caption_takes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  post_draft_id uuid not null references public.post_drafts (id) on delete cascade,
  handle_id uuid not null,
  handle_name text not null,
  platform text not null,
  caption text not null,
  hashtags jsonb not null default '[]'::jsonb,
  alt_text text not null default '',
  created_at timestamptz not null default now(),
  constraint post_draft_caption_takes_handle_check check (
    handle_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ),
  constraint post_draft_caption_takes_name_length check (char_length(handle_name) between 1 and 80),
  constraint post_draft_caption_takes_platform_length check (char_length(platform) between 1 and 40),
  constraint post_draft_caption_takes_caption_length check (char_length(caption) between 1 and 4000),
  constraint post_draft_caption_takes_alt_length check (char_length(alt_text) <= 500),
  constraint post_draft_caption_takes_hashtags_array check (jsonb_typeof(hashtags) = 'array'),
  constraint post_draft_caption_takes_hashtags_size check (char_length(hashtags::text) <= 1000)
);

comment on table public.post_draft_caption_takes is
  'A later caption for one handle on one draft. The first caption stays in post_draft_captions. The app shows the newest take.';

comment on column public.post_draft_caption_takes.created_at is
  'When this take was written. The newest one is the caption on Review the draft.';

create table if not exists public.post_draft_pictures (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  post_draft_id uuid not null references public.post_drafts (id) on delete cascade,
  image_path text not null,
  image_content_type text not null,
  created_at timestamptz not null default now(),
  constraint post_draft_pictures_path_unique unique (image_path),
  constraint post_draft_pictures_path_check check (
    (
      image_content_type = 'image/png'
      and image_path = workspace_id::text || '/' || post_draft_id::text || '/' || id::text || '.png'
    )
    or (
      image_content_type = 'image/jpeg'
      and image_path = workspace_id::text || '/' || post_draft_id::text || '/' || id::text || '.jpg'
    )
    or (
      image_content_type = 'image/webp'
      and image_path = workspace_id::text || '/' || post_draft_id::text || '/' || id::text || '.webp'
    )
  )
);

comment on table public.post_draft_pictures is
  'A later picture for one draft version. The first picture stays on post_drafts.image_path. The app shows the newest file.';

comment on column public.post_draft_pictures.image_path is
  'Path in the private post-draft-images bucket. A new id, so it never replaces picture.png.';

create index if not exists post_draft_caption_takes_latest_idx
  on public.post_draft_caption_takes (workspace_id, post_draft_id, handle_id, created_at desc);

create index if not exists post_draft_pictures_latest_idx
  on public.post_draft_pictures (workspace_id, post_draft_id, created_at desc);

create or replace function private.guard_post_draft_caption_take()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op <> 'INSERT' then
    raise exception 'A redone caption is kept, not changed'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.post_drafts
    where id = new.post_draft_id
      and workspace_id = new.workspace_id
  ) then
    raise exception 'A caption redo belongs to a draft in the same workspace'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_post_draft_caption_take() from public, anon, authenticated;

drop trigger if exists post_draft_caption_takes_guard on public.post_draft_caption_takes;
create trigger post_draft_caption_takes_guard
  before insert or update on public.post_draft_caption_takes
  for each row
  execute function private.guard_post_draft_caption_take();

create or replace function private.guard_post_draft_picture()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op <> 'INSERT' then
    raise exception 'A redone picture is kept, not changed'
      using errcode = '42501';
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

drop trigger if exists post_draft_pictures_guard on public.post_draft_pictures;
create trigger post_draft_pictures_guard
  before insert or update on public.post_draft_pictures
  for each row
  execute function private.guard_post_draft_picture();

alter table public.post_draft_caption_takes enable row level security;
alter table public.post_draft_pictures enable row level security;

drop policy if exists post_draft_caption_takes_select_member on public.post_draft_caption_takes;
create policy post_draft_caption_takes_select_member
  on public.post_draft_caption_takes
  for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_draft_caption_takes_insert_member on public.post_draft_caption_takes;
create policy post_draft_caption_takes_insert_member
  on public.post_draft_caption_takes
  for insert
  to authenticated
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_draft_pictures_select_member on public.post_draft_pictures;
create policy post_draft_pictures_select_member
  on public.post_draft_pictures
  for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_draft_pictures_insert_member on public.post_draft_pictures;
create policy post_draft_pictures_insert_member
  on public.post_draft_pictures
  for insert
  to authenticated
  with check ((select private.is_workspace_member(workspace_id)));

revoke all on table public.post_draft_caption_takes from public, anon, authenticated;
grant select, insert on table public.post_draft_caption_takes to authenticated;

revoke all on table public.post_draft_pictures from public, anon, authenticated;
grant select, insert on table public.post_draft_pictures to authenticated;

-- The first picture is still picture.png. A redo is <picture id>.png in the same folder.
create or replace function private.post_draft_object_ok(object_name text)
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
    and (
      pg_catalog.split_part(object_name, '/', 3) in ('picture.png', 'picture.jpg', 'picture.webp')
      or pg_catalog.split_part(object_name, '/', 3) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$'
    )
    and exists (
      select 1
      from public.post_drafts
      where id = ((storage.foldername(object_name))[2])::uuid
        and workspace_id = ((storage.foldername(object_name))[1])::uuid
    )
  end;
$$;

revoke all on function private.post_draft_object_ok(text) from public, anon, authenticated, service_role;
grant execute on function private.post_draft_object_ok(text) to authenticated, service_role;

comment on function private.post_draft_object_ok(text) is
  'True for the first picture file and for a later redo file named with its picture id.';
