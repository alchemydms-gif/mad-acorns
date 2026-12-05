-- One moderation fallback per image tier, stored on the model row.
-- Standard (MAI-Image 2.7) falls back to best (GPT Image 2.6 Sunburst).
-- Best falls back to standard. Draft (FLUX) has no fallback.
-- The gateway tries that other tier once, with that row's own settings and ceiling.
-- A generations row for a fallback records which model declined. A generations
-- row with refused = true is a moderation block that reported a cost. An
-- uncharged refusal is not inserted.
-- Adds columns and constraints only. Does not delete rows and does not change
-- model ids, prices, or existing generation costs. Safe to run again.

alter table public.model_configs
  add column if not exists fallback_quality_tier text;

alter table public.generations
  add column if not exists fallback_from_model_id text;

alter table public.generations
  add column if not exists refused boolean not null default false;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'model_configs_fallback_quality_tier_check'
      and conrelid = 'public.model_configs'::regclass
  ) then
    alter table public.model_configs
      add constraint model_configs_fallback_quality_tier_check
      check (
        fallback_quality_tier is null
        or (
          fallback_quality_tier in ('draft', 'standard', 'best')
          and fallback_quality_tier <> quality_tier
        )
      );
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'generations_fallback_from_model_id_length'
      and conrelid = 'public.generations'::regclass
  ) then
    alter table public.generations
      add constraint generations_fallback_from_model_id_length
      check (
        fallback_from_model_id is null
        or (
          fallback_from_model_id = btrim(fallback_from_model_id)
          and char_length(fallback_from_model_id) between 1 and 200
        )
      );
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'generations_refused_not_fallback'
      and conrelid = 'public.generations'::regclass
  ) then
    alter table public.generations
      add constraint generations_refused_not_fallback
      check (not refused or fallback_from_model_id is null);
  end if;
end
$$;

comment on column public.model_configs.fallback_quality_tier is
  'Quality tier to try once when this model declines an image prompt for content moderation. Null means no fallback. The other row supplies its own settings and price ceiling.';

comment on column public.generations.fallback_from_model_id is
  'On a successful retry, the model id that declined the prompt for content moderation. Null on a normal call. Image bytes are not stored.';

comment on column public.generations.refused is
  'True when this row is a content-moderation refusal whose response reported a cost above zero. That cost counts toward the monthly cap. Uncharged refusals are not inserted.';

do $$
declare
  updated_count integer;
begin
  update public.model_configs
  set fallback_quality_tier = 'best'
  where enabled
    and asset_type = 'image'
    and quality_tier = 'standard'
    and model_id = 'microsoft/mai-image-2.7';

  get diagnostics updated_count = row_count;
  if updated_count <> 1 then
    raise exception 'Expected to set 1 image standard fallback, updated %', updated_count;
  end if;

  update public.model_configs
  set fallback_quality_tier = 'standard'
  where enabled
    and asset_type = 'image'
    and quality_tier = 'best'
    and model_id = 'openai/gpt-image-2.6-sunburst';

  get diagnostics updated_count = row_count;
  if updated_count <> 1 then
    raise exception 'Expected to set 1 image best fallback, updated %', updated_count;
  end if;

  update public.model_configs
  set fallback_quality_tier = null
  where enabled
    and asset_type = 'image'
    and quality_tier = 'draft'
    and model_id = 'black-forest-labs/flux-3-1-image';

  get diagnostics updated_count = row_count;
  if updated_count <> 1 then
    raise exception 'Expected to leave 1 image draft without a fallback, updated %', updated_count;
  end if;

  if exists (
    select 1
    from public.model_configs
    where asset_type <> 'image'
      and fallback_quality_tier is not null
  ) then
    raise exception 'A non-image row was given a fallback.';
  end if;

  if not exists (
    select 1
    from public.model_configs
    where enabled
      and asset_type = 'image'
      and quality_tier = 'standard'
      and model_id = 'microsoft/mai-image-2.7'
      and fallback_quality_tier = 'best'
      and max_cost_usd = 0.070000
      and image_aspect_ratio = '1:1'
  ) then
    raise exception 'Image standard fallback was not best, or its ceiling changed.';
  end if;

  if not exists (
    select 1
    from public.model_configs
    where enabled
      and asset_type = 'image'
      and quality_tier = 'best'
      and model_id = 'openai/gpt-image-2.6-sunburst'
      and fallback_quality_tier = 'standard'
      and max_cost_usd = 0.150000
      and image_quality = 'high'
  ) then
    raise exception 'Image best fallback was not standard, or its ceiling changed.';
  end if;

  if exists (
    select 1
    from public.model_configs
    where enabled
      and asset_type = 'image'
      and quality_tier = 'draft'
      and fallback_quality_tier is not null
  ) then
    raise exception 'Image draft was given a fallback.';
  end if;
end
$$;
