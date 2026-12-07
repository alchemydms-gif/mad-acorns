-- A saved post can be redone after New post parks its capture.
-- Inserts still require the open capture, so a new draft cannot attach to a parked one.
-- A later update, such as the note written when a piece is redone, is allowed on a parked capture.
-- The draft still cannot move to another brief version. Safe to run more than once.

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

  if tg_op = 'INSERT' and not exists (
    select 1
    from public.post_inputs
    where id = new.post_input_id
      and workspace_id = new.workspace_id
      and status = 'open'
  ) then
    raise exception 'A draft belongs to an open post in the same workspace'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and not exists (
    select 1
    from public.post_inputs
    where id = new.post_input_id
      and workspace_id = new.workspace_id
      and status in ('open', 'draft')
  ) then
    raise exception 'A draft belongs to a post in the same workspace'
      using errcode = '42501';
  end if;

  return new;
end;
$$;
