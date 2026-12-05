-- An idea is included in "Ideas saved earlier and not used" only after
-- the person clicks Save for later. saved_at is that moment.
-- Null means not saved. Existing rows stay null, so they are left out.
-- Clear saved ideas sets this back to null. It does not delete the row.
-- Safe to run more than once.
--
-- Row access stays on the existing post_ideas policies, which use
-- private.is_workspace_member. private.guard_post_idea() allows this
-- column to change: it only refuses a change of workspace, post, set,
-- or position.

alter table public.post_ideas
  add column if not exists saved_at timestamptz;

comment on column public.post_ideas.saved_at is
  'When the person clicked Save for later. Empty means not saved. Clearing saved ideas puts this back to empty and leaves the idea row in place.';

create index if not exists post_ideas_saved_idx
  on public.post_ideas (workspace_id, saved_at desc)
  where saved_at is not null;
