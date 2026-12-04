-- Named models for text and image. Prices were read from
-- https://openrouter.ai/api/v1/models on 2026-12-04.
-- Per-million ceilings are 25 percent above the listed prompt and text-output
-- prices. Per-image ceilings are 25 percent above the listed image-output rate
-- times 1120 tokens, the published count for a 1K image. Image draft and
-- standard stay on Gemini 3.1 Flash Lite Image. Image best is Nano Banana 2.1,
-- a stand-in until the gateway can call the Image API.
-- Updates the six enabled text and image rows in place.
-- Does not delete model_configs rows and does not change generations, so the
-- logged test call stays as history.
-- Video and audio rows are left unchanged, with price ceilings at 0, so the
-- gateway keeps refusing them.
-- Safe to run again: a second run sets the same values.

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
    note = prices.note
  from (
    values
      (
        'text',
        'draft',
        'anthropic/claude-haiku-5.5',
        0.001140,
        1024,
        0.125000,
        0.625000,
        0.000000,
        'Claude Haiku 5.5. OpenRouter price on 2026-12-04 was $0.10 per million input tokens and $0.50 per million output tokens. Ceilings are 25 percent higher. One call may use 4000 characters and 1024 output tokens.'
      ),
      (
        'text',
        'standard',
        'anthropic/claude-sonnet-5.5',
        0.045600,
        2048,
        2.500000,
        12.500000,
        0.000000,
        'Claude Sonnet 5.5. OpenRouter price on 2026-12-04 was $2 per million input tokens and $10 per million output tokens. Ceilings are 25 percent higher. One call may use 8000 characters and 2048 output tokens.'
      ),
      (
        'text',
        'best',
        'anthropic/claude-opus-5.5',
        0.182400,
        4096,
        5.000000,
        25.000000,
        0.000000,
        'Claude Opus 5.5. OpenRouter price on 2026-12-04 was $4 per million input tokens and $20 per million output tokens. Ceilings are 25 percent higher. One call may use 16000 characters and 4096 output tokens.'
      ),
      (
        'image',
        'draft',
        'google/gemini-3.1-flash-lite-image',
        0.047090,
        2048,
        0.312500,
        1.875000,
        0.042000,
        'Gemini 3.1 Flash Lite Image. OpenRouter price on 2026-12-04 was $0.25 per million input tokens, $1.50 per million text output tokens, and $30 per million image-output tokens. The per-image ceiling is 25 percent above a 1K image (1120 tokens, $0.0336).'
      ),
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

  get diagnostics updated_count = row_count;
  if updated_count <> 6 then
    raise exception 'Expected to update 6 enabled text and image rows, updated %', updated_count;
  end if;

  if exists (
    select 1
    from public.model_configs
    where enabled
      and (
        model_id ilike 'openrouter/%'
        or model_id ilike '%router%'
        or model_id ilike '%pareto%'
        or model_id ilike '%auto%'
        or model_id like '~%'
      )
  ) then
    raise exception 'An enabled model row still uses a router or auto model.';
  end if;

  if exists (
    select 1
    from public.model_configs
    where enabled
      and asset_type in ('text', 'image')
      and (
        max_prompt_usd_per_million <= 0
        or max_completion_usd_per_million <= 0
        or (asset_type = 'image' and max_image_usd <= 0)
        or (asset_type = 'text' and max_image_usd <> 0)
      )
  ) then
    raise exception 'A text or image row is missing a price ceiling.';
  end if;

  if exists (
    select 1
    from public.model_configs
    where enabled
      and asset_type in ('video', 'audio')
      and (
        max_prompt_usd_per_million <> 0
        or max_completion_usd_per_million <> 0
        or max_image_usd <> 0
      )
  ) then
    raise exception 'A video or audio row picked up a price. Those calls stay refused.';
  end if;
end
$$;

comment on table public.model_configs is
  'Which OpenRouter model serves an asset type and quality tier, and the most one call may cost. Text and image rows name a specific model. Video and audio stay unpriced so the gateway refuses them.';

comment on column public.model_configs.model_id is
  'Public OpenRouter model id, for example anthropic/claude-haiku-5.5. Not a secret, and not a router such as openrouter/auto.';

comment on column public.model_configs.max_prompt_usd_per_million is
  'USD per million prompt tokens. Sent as provider.max_price.prompt. Text and image rows sit above the listed price.';

comment on column public.model_configs.max_completion_usd_per_million is
  'USD per million completion tokens. Sent as provider.max_price.completion. Text and image rows sit above the listed text-output price.';

comment on column public.model_configs.max_image_usd is
  'USD per image. Sent as provider.max_price.image for image rows. Zero on text, video, and audio.';

-- Shows the rows after a successful run. A failed check above stops before this.
select
  asset_type,
  quality_tier,
  model_id,
  max_cost_usd,
  max_output_tokens,
  max_prompt_usd_per_million,
  max_completion_usd_per_million,
  max_image_usd
from public.model_configs
where enabled
order by asset_type, quality_tier;
