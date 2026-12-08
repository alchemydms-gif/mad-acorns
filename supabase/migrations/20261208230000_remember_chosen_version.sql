-- Remembers which picture version someone picked on a post.
-- Null, with kind "unset", means no choice yet: the screen still shows the newest picture.
-- The first picture lives on the draft row, so choosing it stores kind "original" and no picture id.
-- A later picture stores its post_draft_pictures id. Deleting that picture clears the id,
-- and the row goes back to "unset", so the newest picture is used again.
-- Members already read and update post_drafts for their own workspace. This file does not
-- widen that. A trigger refuses a picture from another post or another workspace.
-- Does not remove rows or files. Safe to run more than once.

alter table public.post_drafts
  add column if not exists chosen_picture_id uuid;

alter table public.post_drafts
  add column if not exists chosen_picture_kind text not null default 'unset';

comment on column public.post_drafts.chosen_picture_id is
  'The later picture version in use on this post. Null when nothing is chosen yet, when the first picture is chosen, or when the chosen picture was deleted.';

comment on column public.post_drafts.chosen_picture_kind is
  'unset: show the newest picture. original: the first picture on this post. picture: chosen_picture_id.';

alter table public.post_drafts drop constraint if exists post_drafts_chosen_picture_check;

alter table public.post_drafts
  add constraint post_drafts_chosen_picture_check
  check (
    (
      chosen_picture_kind = 'unset'
      and chosen_picture_id is null
    )
    or (
      chosen_picture_kind = 'original'
      and chosen_picture_id is null
    )
    or (
      chosen_picture_kind = 'picture'
      and chosen_picture_id is not null
    )
  );

alter table public.post_drafts drop constraint if exists post_drafts_chosen_picture_id_fkey;

alter table public.post_drafts
  add constraint post_drafts_chosen_picture_id_fkey
  foreign key (chosen_picture_id)
  references public.post_draft_pictures (id)
  on delete set null;

create index if not exists post_drafts_chosen_picture_idx
  on public.post_drafts (chosen_picture_id)
  where chosen_picture_id is not null;

-- Runs on every draft write, including the update Postgres does when a picture
-- is deleted and the foreign key clears chosen_picture_id. A cleared id with
-- kind "picture" becomes "unset", which still satisfies the check above.
create or replace function private.guard_chosen_picture()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.chosen_picture_kind is null
    or new.chosen_picture_kind not in ('unset', 'original', 'picture') then
    raise exception 'A chosen picture is unset, the first picture, or a saved version'
      using errcode = '23514';
  end if;

  if new.chosen_picture_id is null and new.chosen_picture_kind = 'picture' then
    new.chosen_picture_kind := 'unset';
  end if;

  if new.chosen_picture_kind = 'picture' then
    if not exists (
      select 1
      from public.post_draft_pictures
      where id = new.chosen_picture_id
        and post_draft_id = new.id
        and workspace_id = new.workspace_id
    ) then
      raise exception 'A chosen picture belongs to this post'
        using errcode = '42501';
    end if;
  elsif new.chosen_picture_id is not null then
    raise exception 'Only a saved picture version has a picture id'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_chosen_picture() from public, anon, authenticated;

drop trigger if exists post_drafts_guard_chosen_picture on public.post_drafts;

create trigger post_drafts_guard_chosen_picture
  before insert or update on public.post_drafts
  for each row
  execute function private.guard_chosen_picture();

comment on function private.guard_chosen_picture() is
  'The chosen picture, when there is one, is a picture row on this same post and workspace. Choosing a version does not call a model.';
