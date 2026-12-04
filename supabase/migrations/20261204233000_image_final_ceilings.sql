-- Final ceilings for image standard and image best.
-- Dave measured a simple prompt on 2026-12-04. MAI-Image 2.7 cost $0.0349.
-- GPT Image 2.6 Sunburst at quality high cost $0.0412. He chose limits above
-- those costs, $0.07 and $0.15, so a complex image still fits. These are his
-- numbers, not 25 percent above the measurement.
-- Updates only max_cost_usd, max_image_usd, and note on those two enabled rows.
-- Does not change the model id, the request shape, token rates, image draft,
-- text, video, or audio. Does not delete rows. Safe to run again.

do $$
declare
  updated_count integer;
begin
  update public.model_configs as config
  set
    max_cost_usd = prices.max_cost_usd,
    max_image_usd = prices.max_image_usd,
    note = prices.note
  from (
    values
      (
        'image',
        'standard',
        'microsoft/mai-image-2.7',
        0.070000::numeric,
        0.070000::numeric,
        'MAI-Image 2.7. Square 1:1 on the Image API. A simple prompt on 2026-12-04 cost $0.0349. The ceiling is the limit Dave chose, $0.07, above that measured cost, with room for a complex image.'
      ),
      (
        'image',
        'best',
        'openai/gpt-image-2.6-sunburst',
        0.150000::numeric,
        0.150000::numeric,
        'GPT Image 2.6 Sunburst, quality high, on the Image API. A simple prompt on 2026-12-04 cost $0.0412. The ceiling is the limit Dave chose, $0.15, above that measured cost, with room for a complex image.'
      )
  ) as prices(asset_type, quality_tier, model_id, max_cost_usd, max_image_usd, note)
  where config.asset_type = prices.asset_type
    and config.quality_tier = prices.quality_tier
    and config.model_id = prices.model_id
    and config.enabled;

  get diagnostics updated_count = row_count;
  if updated_count <> 2 then
    raise exception 'Expected to update 2 image ceilings, updated %', updated_count;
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
      and max_cost_usd = 0.070000
      and max_image_usd = 0.070000
      and max_prompt_usd_per_million = 0
      and max_completion_usd_per_million = 0
      and max_output_tokens = 1
  ) then
    raise exception 'Image standard ceiling was not set to $0.07.';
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
      and max_cost_usd = 0.150000
      and max_image_usd = 0.150000
      and max_prompt_usd_per_million = 0
      and max_completion_usd_per_million = 0
      and max_output_tokens = 1
  ) then
    raise exception 'Image best ceiling was not set to $0.15.';
  end if;

  if not exists (
    select 1
    from public.model_configs
    where enabled
      and asset_type = 'image'
      and quality_tier = 'draft'
      and model_id = 'black-forest-labs/flux-3-1-image'
      and max_cost_usd = 0.009375
      and max_image_usd = 0.009375
  ) then
    raise exception 'Image draft was changed.';
  end if;

  if exists (
    select 1
    from public.model_configs
    where asset_type = 'text'
      and (
        model_id not in (
          'anthropic/claude-haiku-5.5',
          'anthropic/claude-sonnet-5.5',
          'anthropic/claude-opus-5.5'
        )
        or request_api <> 'chat'
      )
  ) then
    raise exception 'A text row was changed.';
  end if;
end
$$;

select
  asset_type,
  quality_tier,
  model_id,
  max_cost_usd,
  max_image_usd
from public.model_configs
where enabled
  and asset_type = 'image'
order by quality_tier;
