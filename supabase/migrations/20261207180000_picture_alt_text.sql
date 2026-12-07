-- Alt text belongs to the picture version, so Back and Forward show the
-- words for that picture. The first picture keeps the alt text on the caption.
-- A later picture stores its own sentence. A failed rewrite keeps the previous
-- words and marks the version stale so the screen can offer a retry.
-- Does not remove rows or files. Safe to run more than once.

alter table public.post_draft_pictures
  add column if not exists alt_text text not null default '',
  add column if not exists alt_stale boolean not null default false;

comment on column public.post_draft_pictures.alt_text is
  'One short sentence describing this picture. Empty on pictures saved before this column. The caption still holds the first picture''s alt text.';

comment on column public.post_draft_pictures.alt_stale is
  'True when a rewrite failed and alt_text is still the previous picture''s words.';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'post_draft_pictures_alt_length'
  ) then
    alter table public.post_draft_pictures
      add constraint post_draft_pictures_alt_length
      check (char_length(alt_text) <= 500);
  end if;
end
$$;

-- A picture file is kept. Only the alt text, the stale flag, and the call list
-- may change, so a retry can replace the sentence without replacing the file.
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

drop policy if exists post_draft_pictures_update_member on public.post_draft_pictures;
create policy post_draft_pictures_update_member
  on public.post_draft_pictures
  for update
  to authenticated
  using ((select private.is_workspace_member(workspace_id)))
  with check ((select private.is_workspace_member(workspace_id)));

grant update on table public.post_draft_pictures to authenticated;

comment on function private.guard_post_draft_picture() is
  'A picture file stays. A member may update only the alt text, the stale flag, and the call list.';
