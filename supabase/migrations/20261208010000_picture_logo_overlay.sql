-- A finished picture is the clean model file with the logo drawn on in the app.
-- The clean file stays at the path the picture already uses.
-- The finished file is a second object, only when a logo was drawn.
-- A picture with no logo keeps one file. image_path is both copies.
-- Safe to run more than once. Run the whole file in the Supabase SQL editor.
-- Does not remove rows or files.

alter table public.post_drafts
  add column if not exists finished_image_path text,
  add column if not exists logo_placements jsonb not null default '[]'::jsonb,
  add column if not exists logo_overlay_failed boolean not null default false;

alter table public.post_draft_pictures
  add column if not exists finished_image_path text,
  add column if not exists logo_placements jsonb not null default '[]'::jsonb,
  add column if not exists logo_overlay_failed boolean not null default false;

comment on column public.post_drafts.finished_image_path is
  'Path of the picture with the logo drawn on. Empty when this version has no logo, or the logo could not be drawn. The clean model file stays in image_path.';

comment on column public.post_drafts.logo_placements is
  'The logos drawn on this picture: which file, which corner, the size, the gap, and the box as fractions of the picture.';

comment on column public.post_drafts.logo_overlay_failed is
  'True when a logo was requested and the drawing failed. The clean picture is still kept.';

comment on column public.post_draft_pictures.finished_image_path is
  'Path of this later picture with the logo drawn on. Empty when this version has no logo, or the logo could not be drawn.';

comment on column public.post_draft_pictures.logo_placements is
  'The logos drawn on this later picture. Same shape as post_drafts.logo_placements.';

comment on column public.post_draft_pictures.logo_overlay_failed is
  'True when a logo was requested for this later picture and the drawing failed.';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'post_drafts_finished_path_check') then
    alter table public.post_drafts
      add constraint post_drafts_finished_path_check
      check (
        finished_image_path is null
        or (
          image_content_type = 'image/png'
          and finished_image_path = workspace_id::text || '/' || id::text || '/picture-finished.png'
        )
        or (
          image_content_type = 'image/jpeg'
          and finished_image_path = workspace_id::text || '/' || id::text || '/picture-finished.jpg'
        )
        or (
          image_content_type = 'image/webp'
          and finished_image_path = workspace_id::text || '/' || id::text || '/picture-finished.webp'
        )
      );
  end if;

  if not exists (select 1 from pg_constraint where conname = 'post_drafts_logo_placements_check') then
    alter table public.post_drafts
      add constraint post_drafts_logo_placements_check
      check (
        jsonb_typeof(logo_placements) = 'array'
        and char_length(logo_placements::text) <= 8000
      );
  end if;

  if not exists (select 1 from pg_constraint where conname = 'post_draft_pictures_finished_path_check') then
    alter table public.post_draft_pictures
      add constraint post_draft_pictures_finished_path_check
      check (
        finished_image_path is null
        or (
          image_content_type = 'image/png'
          and finished_image_path = workspace_id::text || '/' || post_draft_id::text || '/' || id::text || '-finished.png'
        )
        or (
          image_content_type = 'image/jpeg'
          and finished_image_path = workspace_id::text || '/' || post_draft_id::text || '/' || id::text || '-finished.jpg'
        )
        or (
          image_content_type = 'image/webp'
          and finished_image_path = workspace_id::text || '/' || post_draft_id::text || '/' || id::text || '-finished.webp'
        )
      );
  end if;

  if not exists (select 1 from pg_constraint where conname = 'post_draft_pictures_logo_placements_check') then
    alter table public.post_draft_pictures
      add constraint post_draft_pictures_logo_placements_check
      check (
        jsonb_typeof(logo_placements) = 'array'
        and char_length(logo_placements::text) <= 8000
      );
  end if;
end
$$;

-- The clean file still cannot change. A member may set the finished path,
-- the placement list, and the failure flag, including a free retry after a
-- failed drawing. Alt text, the stale flag, and the call list stay editable.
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
    then
      raise exception 'A redone picture is kept, not changed'
        using errcode = '42501';
    end if;
    -- finished_image_path, logo_placements, and logo_overlay_failed may change.
    -- alt_text, alt_stale, and calls may change, as before.
    return new;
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
  'The clean picture file stays. A member may update the alt text, the stale flag, the call list, the finished path, the logo placement, and the overlay failure flag.';

-- The finished file sits beside the clean file in the same private bucket.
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
      pg_catalog.split_part(object_name, '/', 3) in (
        'picture.png', 'picture.jpg', 'picture.webp',
        'picture-finished.png', 'picture-finished.jpg', 'picture-finished.webp'
      )
      or pg_catalog.split_part(object_name, '/', 3) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$'
      or pg_catalog.split_part(object_name, '/', 3) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-finished\.(png|jpg|webp)$'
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
  'True for the clean picture file and for the optional finished file with the logo drawn on.';
