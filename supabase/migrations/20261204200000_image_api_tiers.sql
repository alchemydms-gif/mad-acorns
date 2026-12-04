-- Image draft moves to FLUX 3.1 on OpenRouter's Image API.
-- Price read on 2026-12-04 from
-- https://openrouter.ai/api/v1/images/models/black-forest-labs/flux-3-1-image/endpoints
-- Variant low_1k is $0.0075 per image. Low is the fast mode. The docs say
-- omitting quality uses high, which is $0.015 at 1K, so the call sends low
-- and 1K on purpose. There is no separate token charge.
-- The ceiling is 25 percent higher: $0.009375.
--
-- Image standard and image best stay on their current chat models.
-- Read the same day:
-- https://openrouter.ai/api/v1/images/models/microsoft/mai-image-2.7/endpoints
-- lists $5 per million text-input tokens and $34 per million image-output
-- tokens, and no token count for one picture.
-- https://openrouter.ai/api/v1/images/models/openai/gpt-image-2.6-sunburst/endpoints
-- lists $5 per million text-input tokens and $30 per million image-output
-- tokens. Quality changes how many tokens a picture uses, and that count is
-- not published for low, medium, high, or xhigh.
--
-- Does not delete model_configs or generations rows. Does not change text,
-- video, or audio rows. Safe to run again: a second run sets the same values.

alter table public.model_configs
  add column if not exists request_api text not null default 'chat';

alter table public.model_configs
  add column if not exists image_resolution text;

alter table public.model_configs
  add column if not exists image_quality text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'model_configs_request_api_check'
      and conrelid = 'public.model_configs'::regclass
  ) then
    alter table public.model_configs
      add constraint model_configs_request_api_check
      check (request_api in ('chat', 'images'));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'model_configs_image_resolution_check'
      and conrelid = 'public.model_configs'::regclass
  ) then
    alter table public.model_configs
      add constraint model_configs_image_resolution_check
      check (
        image_resolution is null
        or image_resolution in ('512', '768', '1K', '1.5K', '2K', '2.5K', '3.5K', '4K', '8K')
      );
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'model_configs_image_quality_check'
      and conrelid = 'public.model_configs'::regclass
  ) then
    alter table public.model_configs
      add constraint model_configs_image_quality_check
      check (
        image_quality is null
        or image_quality in ('low', 'medium', 'high', 'xhigh')
      );
  end if;
end
$$;

comment on column public.model_configs.request_api is
  'chat uses OpenRouter chat completions. images uses the Image API. Text rows stay on chat.';

comment on column public.model_configs.image_resolution is
  'Resolution sent to the Image API, such as 1K. Null on chat rows.';

comment on column public.model_configs.image_quality is
  'Quality sent to the Image API: low, medium, high, or xhigh. Never max. Null on chat rows.';

do $$
declare
  updated_count integer;
begin
  update public.model_configs
  set
    model_id = 'black-forest-labs/flux-3-1-image',
    max_cost_usd = 0.009375,
    max_output_tokens = 1,
    max_prompt_usd_per_million = 0,
    max_completion_usd_per_million = 0,
    max_image_usd = 0.009375,
    request_api = 'images',
    image_resolution = '1K',
    image_quality = 'low',
    note = 'FLUX 3.1 Image on the Image API. On 2026-12-04 OpenRouter listed low quality at 1K as $0.0075 per image, with no token charge. Omitting quality bills high. The ceiling is 25 percent above the low price. One image at that size and quality.'
  where asset_type = 'image'
    and quality_tier = 'draft'
    and enabled;

  get diagnostics updated_count = row_count;
  if updated_count <> 1 then
    raise exception 'Expected to update 1 enabled image draft row, updated %', updated_count;
  end if;

  if not exists (
    select 1
    from public.model_configs
    where enabled
      and asset_type = 'image'
      and quality_tier = 'draft'
      and model_id = 'black-forest-labs/flux-3-1-image'
      and request_api = 'images'
      and image_resolution = '1K'
      and image_quality = 'low'
      and max_cost_usd = 0.009375
      and max_image_usd = 0.009375
      and max_prompt_usd_per_million = 0
      and max_completion_usd_per_million = 0
  ) then
    raise exception 'Image draft was not set to FLUX 3.1 at the published ceiling.';
  end if;

  if exists (
    select 1
    from public.model_configs
    where asset_type = 'text'
      and (
        request_api <> 'chat'
        or image_resolution is not null
        or image_quality is not null
      )
  ) then
    raise exception 'A text row was changed. Text stays on chat completions.';
  end if;

  if exists (
    select 1
    from public.model_configs
    where asset_type = 'image'
      and quality_tier in ('standard', 'best')
      and request_api <> 'chat'
  ) then
    raise exception 'Image standard or best was switched without a published per-image price.';
  end if;

  if exists (
    select 1
    from public.model_configs
    where asset_type in ('video', 'audio')
      and (
        request_api <> 'chat'
        or max_prompt_usd_per_million <> 0
        or max_completion_usd_per_million <> 0
        or max_image_usd <> 0
      )
  ) then
    raise exception 'A video or audio row was changed. Those calls stay refused.';
  end if;
end
$$;

select
  asset_type,
  quality_tier,
  model_id,
  request_api,
  image_resolution,
  image_quality,
  max_cost_usd,
  max_image_usd
from public.model_configs
where enabled
order by asset_type, quality_tier;
