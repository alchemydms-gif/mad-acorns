-- Crop, quarter-turn rotation, and brightness for a photo used as the picture.
-- Settings live on the picture version. The untouched original is not changed.
-- The clean JPEG is rendered from that original plus these settings.
-- Existing row policies on both tables already cover every column, including
-- this one. No new policy. The current app ignores the column.
-- Does not remove or rename anything. Safe to run more than once.

alter table public.post_drafts
  add column if not exists photo_adjustments jsonb not null default '{"crop":{"x":0,"y":0,"width":1,"height":1},"rotation":0,"brightness":0}'::jsonb;

alter table public.post_draft_pictures
  add column if not exists photo_adjustments jsonb not null default '{"crop":{"x":0,"y":0,"width":1,"height":1},"rotation":0,"brightness":0}'::jsonb;

comment on column public.post_drafts.photo_adjustments is
  'Crop as fractions of the oriented, rotated photo, a quarter-turn rotation (0, 90, 180, 270), and brightness from -50 to 50. Empty settings mean the full original. The original file is never rewritten.';

comment on column public.post_draft_pictures.photo_adjustments is
  'Same shape as post_drafts.photo_adjustments. Copied onto a new picture version the way text is. Redo caption does not clear it.';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'post_drafts_photo_adjustments_check') then
    alter table public.post_drafts
      add constraint post_drafts_photo_adjustments_check
      check (
        jsonb_typeof(photo_adjustments) = 'object'
        and char_length(photo_adjustments::text) <= 400
      );
  end if;

  if not exists (select 1 from pg_constraint where conname = 'post_draft_pictures_photo_adjustments_check') then
    alter table public.post_draft_pictures
      add constraint post_draft_pictures_photo_adjustments_check
      check (
        jsonb_typeof(photo_adjustments) = 'object'
        and char_length(photo_adjustments::text) <= 400
      );
  end if;
end
$$;
