-- Image standard moves to MAI-Image 2.7 and image best moves to GPT Image
-- 2.6 Sunburst, both on OpenRouter's Image API. Read on 2026-12-04 from
-- https://openrouter.ai/api/v1/images/models/microsoft/mai-image-2.7/endpoints
-- and
-- https://openrouter.ai/api/v1/images/models/openai/gpt-image-2.6-sunburst/endpoints
--
-- Neither endpoint accepts resolution, so neither row stores or sends one.
-- MAI-Image 2.7 accepts aspect_ratio and has no quality. The standard row
-- stores 1:1, the square shape. The check below is that endpoint's list:
-- 1:1, 4:3, 3:4, 16:9, 9:16, 3:2, 2:3, auto.
-- GPT Image 2.6 Sunburst accepts quality high. aspect_ratio is optional on
-- that endpoint, so the best row leaves it null and the call does not send one.
-- The gateway still refuses every GPT Image quality other than high.
--
-- Both bills are per token, and OpenRouter does not publish the token count
-- for one picture. The ceilings below are temporary flat reserves, not the
-- 25 percent rule: $0.10 for MAI-Image 2.7 and $0.30 for GPT Image at quality
-- high. Token rates are 0 so the reserve does not grow with the prompt. A
-- later migration sets each ceiling to 25 percent above a measured call.
-- max_output_tokens is 1, matching image draft, because the Image API call
-- does not send a token cap.
--
-- Does not delete model_configs or generations rows. Does not change text,
-- video, audio, or image draft. Safe to run again: a second run sets the
-- same values.
--
-- Gemini rows this replaces, as they stood after 20261204200000_image_api_tiers.sql.
-- Image standard: google/gemini-3.1-flash-lite-image, chat, max_cost_usd 0.048340,
-- max_image_usd 0.042000, prompt 0.312500, completion 1.875000, max_output_tokens 2048.
-- Image best: google/gemini-nano-banana-2.1, chat, max_cost_usd 0.076200,
-- max_image_usd 0.042000, prompt 1.875000, completion 9.375000, max_output_tokens 2048.
-- Both had null resolution and null quality.
--
-- Restore the Gemini chat rows with one edit: delete this opening line and the
-- closing star-slash line, then run the statement once.
/*
update public.model_configs as config
set
  model_id = prices.model_id,
  max_cost_usd = prices.max_cost_usd,
  max_output_tokens = prices.max_output_tokens,
  max_prompt_usd_per_million = prices.prompt_price,
  max_completion_usd_per_million = prices.completion_price,
  max_image_usd = prices.image_price,
  request_api = 'chat',
  image_resolution = null,
  image_quality = null,
  image_aspect_ratio = null,
  note = prices.note
from (
  values
    (
      'image',
      'standard',
      'google/gemini-3.1-flash-lite-image',
      0.048340,
      2048,
      0.312500,
      1.875000,
      0.042000,
      'Same Gemini 3.1 Flash Lite Image as draft, with a longer prompt allowance. Prices match the draft row. One call may use 8000 characters, 2048 output tokens, and one 1K image.'
    ),
    (
      'image',
      'best',
      'google/gemini-nano-banana-2.1',
      0.076200,
      2048,
      1.875000,
      9.375000,
      0.042000,
      'Nano Banana 2.1. OpenRouter price on 2026-12-04 was $1.50 per million input tokens, $7.50 per million text output tokens, and $30 per million image-output tokens. Per-image ceiling is 25 percent above a 1K image (1120 tokens, $0.0336).'
    )
) as prices(
  asset_type,
  quality_tier,
  model_id,
  max_cost_usd,
  max_output_tokens,
  prompt_price,
  completion_price,
  image_price,
  note
)
where config.asset_type = prices.asset_type
  and config.quality_tier = prices.quality_tier
  and config.enabled;
*/

alter table public.model_configs
  add column if not exists image_aspect_ratio text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'model_configs_image_aspect_ratio_check'
      and conrelid = 'public.model_configs'::regclass
  ) then
    alter table public.model_configs
      add constraint model_configs_image_aspect_ratio_check
      check (
        image_aspect_ratio is null
        or image_aspect_ratio in ('1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3', 'auto')
      );
  end if;
end
$$;

comment on column public.model_configs.image_aspect_ratio is
  'Aspect ratio sent to the Image API, such as 1:1. Null when the call does not send a shape. The allowed values are the ones MAI-Image 2.7 lists.';

do $$
declare
  updated_count integer;
begin
  update public.model_configs as config
  set
    model_id = prices.model_id,
    max_cost_usd = prices.max_cost_usd,
    max_output_tokens = prices.max_output_tokens,
    max_prompt_usd_per_million = prices.prompt_price,
    max_completion_usd_per_million = prices.completion_price,
    max_image_usd = prices.image_price,
    request_api = 'images',
    image_resolution = null,
    image_quality = prices.image_quality,
    image_aspect_ratio = prices.image_aspect_ratio,
    note = prices.note
  from (
    values
      (
        'image',
        'standard',
        'microsoft/mai-image-2.7',
        0.100000::numeric,
        1,
        0.000000::numeric,
        0.000000::numeric,
        0.100000::numeric,
        null::text,
        '1:1',
        'MAI-Image 2.7 on the Image API. Sends aspect ratio 1:1 only. No resolution and no quality. Temporary ceiling $0.10 per image until the measured cost is known. Token rates are 0 so that ceiling is the whole reserve.'
      ),
      (
        'image',
        'best',
        'openai/gpt-image-2.6-sunburst',
        0.300000::numeric,
        1,
        0.000000::numeric,
        0.000000::numeric,
        0.300000::numeric,
        'high',
        null::text,
        'GPT Image 2.6 Sunburst on the Image API. Sends quality high and no resolution. Temporary ceiling $0.30 per image until the measured cost is known. Token rates are 0 so that ceiling is the whole reserve.'
      )
  ) as prices(
    asset_type,
    quality_tier,
    model_id,
    max_cost_usd,
    max_output_tokens,
    prompt_price,
    completion_price,
    image_price,
    image_quality,
    image_aspect_ratio,
    note
  )
  where config.asset_type = prices.asset_type
    and config.quality_tier = prices.quality_tier
    and config.enabled;

  get diagnostics updated_count = row_count;
  if updated_count <> 2 then
    raise exception 'Expected to update 2 enabled image standard and best rows, updated %', updated_count;
  end if;

  if not exists (
    select 1
    from public.model_configs
    where enabled
      and asset_type = 'image'
      and quality_tier = 'standard'
      and model_id = 'microsoft/mai-image-2.7'
      and request_api = 'images'
      and image_resolution is null
      and image_quality is null
      and image_aspect_ratio = '1:1'
      and max_cost_usd = 0.100000
      and max_image_usd = 0.100000
      and max_prompt_usd_per_million = 0
      and max_completion_usd_per_million = 0
      and max_output_tokens = 1
  ) then
    raise exception 'Image standard was not set to MAI-Image 2.7 at the temporary ceiling.';
  end if;

  if not exists (
    select 1
    from public.model_configs
    where enabled
      and asset_type = 'image'
      and quality_tier = 'best'
      and model_id = 'openai/gpt-image-2.6-sunburst'
      and request_api = 'images'
      and image_resolution is null
      and image_quality = 'high'
      and image_aspect_ratio is null
      and max_cost_usd = 0.300000
      and max_image_usd = 0.300000
      and max_prompt_usd_per_million = 0
      and max_completion_usd_per_million = 0
      and max_output_tokens = 1
  ) then
    raise exception 'Image best was not set to GPT Image 2.6 Sunburst at quality high.';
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
      and image_aspect_ratio is null
      and max_cost_usd = 0.009375
  ) then
    raise exception 'Image draft was changed. It stays on FLUX 3.1.';
  end if;

  if exists (
    select 1
    from public.model_configs
    where asset_type = 'text'
      and (
        request_api <> 'chat'
        or image_resolution is not null
        or image_quality is not null
        or image_aspect_ratio is not null
      )
  ) then
    raise exception 'A text row was changed. Text stays on chat completions.';
  end if;

  if exists (
    select 1
    from public.model_configs
    where asset_type in ('video', 'audio')
      and (
        request_api <> 'chat'
        or image_resolution is not null
        or image_quality is not null
        or image_aspect_ratio is not null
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
  image_aspect_ratio,
  max_cost_usd,
  max_image_usd
from public.model_configs
where enabled
order by asset_type, quality_tier;
