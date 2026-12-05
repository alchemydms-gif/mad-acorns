-- The draft made from a saved brief: one caption per handle, and one picture per version.
-- Pictures live in a private bucket. Postgres stores the path, not the bytes.
-- A new brief version keeps its own draft. Older drafts stay. Nothing is deleted.
-- Safe to run more than once.

create table if not exists public.post_drafts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  post_brief_id uuid not null references public.post_briefs (id) on delete cascade,
  post_input_id uuid not null references public.post_inputs (id) on delete cascade,
  brief_version integer not null,
  variant integer not null,
  image_path text,
  image_content_type text,
  status text not null default 'partial',
  notice text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint post_drafts_version_check check (brief_version >= 1 and brief_version <= 1000),
  constraint post_drafts_variant_check check (variant >= 1 and variant <= 5),
  constraint post_drafts_status_check check (status in ('partial', 'ready')),
  constraint post_drafts_notice_length check (char_length(notice) <= 400),
  constraint post_drafts_image_type_check check (
    (image_path is null and image_content_type is null)
    or (
      image_path is not null
      and image_content_type in ('image/png', 'image/jpeg', 'image/webp')
    )
  ),
  constraint post_drafts_image_path_check check (
    image_path is null
    or image_path = workspace_id::text || '/' || id::text || '/picture.png'
    or image_path = workspace_id::text || '/' || id::text || '/picture.jpg'
    or image_path = workspace_id::text || '/' || id::text || '/picture.webp'
  ),
  constraint post_drafts_one_variant unique (post_brief_id, brief_version, variant)
);

comment on table public.post_drafts is
  'One generated version of a saved brief. Status stays partial until every handle has a caption and the picture is stored.';

comment on column public.post_drafts.variant is
  'Which version of the brief this is, starting at 1. The brief''s variations field says how many to make.';

comment on column public.post_drafts.image_path is
  'Path in the private post-draft-images bucket. Empty until the picture is stored. The bytes are not in this table.';

comment on column public.post_drafts.notice is
  'A plain message when this make stopped early, for example the monthly cap. Empty when there is nothing to say.';

create table if not exists public.post_draft_captions (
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
  constraint post_draft_captions_one_handle unique (post_draft_id, handle_id),
  constraint post_draft_captions_handle_check check (
    handle_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ),
  constraint post_draft_captions_name_length check (char_length(handle_name) between 1 and 80),
  constraint post_draft_captions_platform_length check (char_length(platform) between 1 and 40),
  constraint post_draft_captions_caption_length check (char_length(caption) between 1 and 4000),
  constraint post_draft_captions_alt_length check (char_length(alt_text) <= 500),
  constraint post_draft_captions_hashtags_array check (jsonb_typeof(hashtags) = 'array'),
  constraint post_draft_captions_hashtags_size check (char_length(hashtags::text) <= 1000)
);

comment on table public.post_draft_captions is
  'The caption, hashtags, and alt text for one handle on one draft version. Written once. Redo is a later step.';

comment on column public.post_draft_captions.handle_name is
  'The handle name copied from the brief, so the draft still reads if the handle is renamed later.';

create index if not exists post_drafts_workspace_idx
  on public.post_drafts (workspace_id, updated_at desc);

create index if not exists post_drafts_brief_idx
  on public.post_drafts (post_brief_id, brief_version, variant);

create index if not exists post_draft_captions_draft_idx
  on public.post_draft_captions (post_draft_id);

create or replace function private.set_post_draft_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

revoke all on function private.set_post_draft_updated_at() from public, anon, authenticated;

drop trigger if exists post_drafts_set_updated_at on public.post_drafts;
create trigger post_drafts_set_updated_at
  before update on public.post_drafts
  for each row
  execute function private.set_post_draft_updated_at();

create or replace function private.guard_post_draft()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (
    new.workspace_id is distinct from old.workspace_id
    or new.post_brief_id is distinct from old.post_brief_id
    or new.post_input_id is distinct from old.post_input_id
    or new.brief_version is distinct from old.brief_version
    or new.variant is distinct from old.variant
  ) then
    raise exception 'A draft stays on the brief version it was made for'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.post_briefs
    where id = new.post_brief_id
      and workspace_id = new.workspace_id
      and post_input_id = new.post_input_id
  ) then
    raise exception 'A draft belongs to a brief in the same workspace'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.post_brief_versions
    where post_brief_id = new.post_brief_id
      and workspace_id = new.workspace_id
      and version = new.brief_version
  ) then
    raise exception 'A draft belongs to a saved brief version'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.post_inputs
    where id = new.post_input_id
      and workspace_id = new.workspace_id
      and status = 'open'
  ) then
    raise exception 'A draft belongs to an open post in the same workspace'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_post_draft() from public, anon, authenticated;

drop trigger if exists post_drafts_guard on public.post_drafts;
create trigger post_drafts_guard
  before insert or update on public.post_drafts
  for each row
  execute function private.guard_post_draft();

create or replace function private.guard_post_draft_caption()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op <> 'INSERT' then
    raise exception 'A generated caption cannot be changed'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.post_drafts
    where id = new.post_draft_id
      and workspace_id = new.workspace_id
  ) then
    raise exception 'A caption belongs to a draft in the same workspace'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_post_draft_caption() from public, anon, authenticated;

drop trigger if exists post_draft_captions_guard on public.post_draft_captions;
create trigger post_draft_captions_guard
  before insert or update on public.post_draft_captions
  for each row
  execute function private.guard_post_draft_caption();

alter table public.post_drafts enable row level security;
alter table public.post_draft_captions enable row level security;

drop policy if exists post_drafts_select_member on public.post_drafts;
create policy post_drafts_select_member
  on public.post_drafts
  for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_drafts_insert_member on public.post_drafts;
create policy post_drafts_insert_member
  on public.post_drafts
  for insert
  to authenticated
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_drafts_update_member on public.post_drafts;
create policy post_drafts_update_member
  on public.post_drafts
  for update
  to authenticated
  using ((select private.is_workspace_member(workspace_id)))
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_draft_captions_select_member on public.post_draft_captions;
create policy post_draft_captions_select_member
  on public.post_draft_captions
  for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_draft_captions_insert_member on public.post_draft_captions;
create policy post_draft_captions_insert_member
  on public.post_draft_captions
  for insert
  to authenticated
  with check ((select private.is_workspace_member(workspace_id)));

revoke all on table public.post_drafts from public, anon, authenticated;
grant select, insert, update on table public.post_drafts to authenticated;

revoke all on table public.post_draft_captions from public, anon, authenticated;
grant select, insert on table public.post_draft_captions to authenticated;

-- Private bucket. Path shape: <workspace_id>/<post_draft_id>/picture.png
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'post-draft-images',
  'post-draft-images',
  false,
  4194304,
  array['image/png', 'image/jpeg', 'image/webp']::text[]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function private.post_draft_workspace_id(object_name text)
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

revoke all on function private.post_draft_workspace_id(text) from public, anon, authenticated, service_role;
grant execute on function private.post_draft_workspace_id(text) to authenticated, service_role;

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
    and pg_catalog.split_part(object_name, '/', 3) in ('picture.png', 'picture.jpg', 'picture.webp')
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

drop policy if exists post_draft_images_objects_select on storage.objects;
create policy post_draft_images_objects_select
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'post-draft-images'
    and (select private.is_workspace_member(private.post_draft_workspace_id(name)))
    and (select private.post_draft_object_ok(name))
  );

drop policy if exists post_draft_images_objects_insert on storage.objects;
create policy post_draft_images_objects_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'post-draft-images'
    and (select private.is_workspace_member(private.post_draft_workspace_id(name)))
    and (select private.post_draft_object_ok(name))
  );

drop policy if exists post_draft_images_objects_update on storage.objects;
create policy post_draft_images_objects_update
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'post-draft-images'
    and (select private.is_workspace_member(private.post_draft_workspace_id(name)))
    and (select private.post_draft_object_ok(name))
  )
  with check (
    bucket_id = 'post-draft-images'
    and (select private.is_workspace_member(private.post_draft_workspace_id(name)))
    and (select private.post_draft_object_ok(name))
  );

drop policy if exists post_draft_images_objects_delete on storage.objects;
create policy post_draft_images_objects_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'post-draft-images'
    and (select private.is_workspace_member(private.post_draft_workspace_id(name)))
    and (select private.post_draft_object_ok(name))
  );
