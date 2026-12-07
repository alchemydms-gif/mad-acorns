-- OpenRouter's generation API accepts ids matching ^gen-[0-9A-Za-z-]+$
-- of at most 128 characters (GET /api/v1/generation, checked 2026-12-07).
-- The earlier check allowed only 120 characters after "gen-" (124 in total),
-- so a legitimate id of 125 to 128 characters was rejected.
-- This replaces that check with the documented limit. It does not delete rows.
-- Rows that already passed the old check still pass. Safe to run more than once.

alter table public.generations
  drop constraint if exists generations_provider_generation_id_check;

alter table public.generations
  add constraint generations_provider_generation_id_check
  check (
    provider_generation_id is null
    or (
      provider_generation_id = btrim(provider_generation_id)
      and char_length(provider_generation_id) <= 128
      and provider_generation_id ~ '^gen-[0-9A-Za-z-]+$'
    )
  );

comment on column public.generations.provider_generation_id is
  'OpenRouter generation id (gen-..., at most 128 characters) for this call. Null when the reply had no id, or when that id could not be stored. Used to match the OpenRouter Activity page. Not an API key.';
