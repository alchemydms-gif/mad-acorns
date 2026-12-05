-- Copies the model, the prompt, and the logged cost onto each caption and picture.
-- The generation log already stores those facts. This is the link to the piece.
-- Older rows stay, with an empty list. Does not remove rows. Safe to run more than once.

alter table public.post_drafts
  add column if not exists calls jsonb not null default '[]'::jsonb;

alter table public.post_draft_captions
  add column if not exists calls jsonb not null default '[]'::jsonb;

alter table public.post_draft_caption_takes
  add column if not exists calls jsonb not null default '[]'::jsonb;

alter table public.post_draft_pictures
  add column if not exists calls jsonb not null default '[]'::jsonb;

comment on column public.post_drafts.calls is
  'The call that stored the first picture: model, prompt, and cost. Empty until a picture is saved, and empty on drafts made before this column.';

comment on column public.post_draft_captions.calls is
  'The call or calls that wrote this caption, including a rejected first try. Empty on captions made before this column.';

comment on column public.post_draft_caption_takes.calls is
  'The call or calls that wrote this later caption. Empty on takes made before this column.';

comment on column public.post_draft_pictures.calls is
  'The call that stored this later picture. Empty on pictures made before this column.';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'post_drafts_calls_check') then
    alter table public.post_drafts
      add constraint post_drafts_calls_check
      check (jsonb_typeof(calls) = 'array' and char_length(calls::text) <= 80000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'post_draft_captions_calls_check') then
    alter table public.post_draft_captions
      add constraint post_draft_captions_calls_check
      check (jsonb_typeof(calls) = 'array' and char_length(calls::text) <= 80000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'post_draft_caption_takes_calls_check') then
    alter table public.post_draft_caption_takes
      add constraint post_draft_caption_takes_calls_check
      check (jsonb_typeof(calls) = 'array' and char_length(calls::text) <= 80000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'post_draft_pictures_calls_check') then
    alter table public.post_draft_pictures
      add constraint post_draft_pictures_calls_check
      check (jsonb_typeof(calls) = 'array' and char_length(calls::text) <= 80000);
  end if;
end
$$;

-- Reading a draft stays limited to members of its workspace. Restated so this file carries the rule.
drop policy if exists post_drafts_select_member on public.post_drafts;
create policy post_drafts_select_member
  on public.post_drafts
  for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_draft_captions_select_member on public.post_draft_captions;
create policy post_draft_captions_select_member
  on public.post_draft_captions
  for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_draft_caption_takes_select_member on public.post_draft_caption_takes;
create policy post_draft_caption_takes_select_member
  on public.post_draft_caption_takes
  for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_draft_pictures_select_member on public.post_draft_pictures;
create policy post_draft_pictures_select_member
  on public.post_draft_pictures
  for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));
