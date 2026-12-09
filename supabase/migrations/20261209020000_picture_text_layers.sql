-- Text the app draws on a picture. The clean file stays without text or a logo.
-- Positions are fractions of the picture, stored with each version.
-- The current app ignores this column. Safe to run more than once.
-- Does not remove or rename anything.

alter table public.post_drafts
  add column if not exists text_layers jsonb not null default '[]'::jsonb;

alter table public.post_draft_pictures
  add column if not exists text_layers jsonb not null default '[]'::jsonb;

comment on column public.post_drafts.text_layers is
  'Words drawn by the app on the finished picture: font, color, outline, and the box as fractions of the picture. Empty when this version has no app-drawn text.';

comment on column public.post_draft_pictures.text_layers is
  'Words drawn by the app on this later picture. Same shape as post_drafts.text_layers.';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'post_drafts_text_layers_check') then
    alter table public.post_drafts
      add constraint post_drafts_text_layers_check
      check (
        jsonb_typeof(text_layers) = 'array'
        and char_length(text_layers::text) <= 8000
      );
  end if;

  if not exists (select 1 from pg_constraint where conname = 'post_draft_pictures_text_layers_check') then
    alter table public.post_draft_pictures
      add constraint post_draft_pictures_text_layers_check
      check (
        jsonb_typeof(text_layers) = 'array'
        and char_length(text_layers::text) <= 8000
      );
  end if;
end
$$;
