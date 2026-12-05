-- New post sets the previous unfinished capture aside as status "draft" and
-- starts blank. One open row per workspace stays. Draft rows are kept.
-- This file does not update or delete any existing rows. Safe to run more than once.
--
-- An unfinished draft is the newest non-empty capture that has not been posted.
-- Non-empty means a note, a photo, a link, an idea, or a brief. Posting is a
-- later step, so every non-empty parked capture is unfinished. A completely
-- empty capture is not parked, and clicking New post does not insert a row.
--
-- guard_post_inspiration, guard_post_idea_set, and guard_post_brief already
-- require status = 'open'. Continue sets a draft back to open, so a reopened
-- draft can take photos, links, ideas, and brief edits again. A parked draft
-- cannot. Those functions are left as they are. guard_post_idea and
-- guard_post_brief_version do not read that status.

alter table public.post_inputs drop constraint if exists post_inputs_status_check;

alter table public.post_inputs
  add constraint post_inputs_status_check
  check (status in ('open', 'draft'));

comment on table public.post_inputs is
  'A "What''s on your mind?" capture. One open row per workspace. Status draft keeps an unfinished capture after New post.';

comment on column public.post_inputs.status is
  'open is the capture on screen. draft is an unfinished capture set aside by New post. Continue sets a draft back to open. Posted is a later status.';

comment on index public.post_inputs_one_open_per_workspace is
  'One open capture per workspace. Draft rows sit beside it and are not unique.';
