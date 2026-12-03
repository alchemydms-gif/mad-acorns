-- max_cost_usd is the hard ceiling for one call. The gateway turns the other
-- columns into OpenRouter max_tokens and provider.max_price, then refuses when
-- the worst case from those limits would exceed the ceiling.
-- Prices are placeholders. Video and audio stay 0: OpenRouter's video API has
-- no max_price, and max_price has no audio field.

alter table public.model_configs
  add column max_output_tokens integer not null default 256,
  add column max_prompt_usd_per_million numeric(12, 6) not null default 0,
  add column max_completion_usd_per_million numeric(12, 6) not null default 0,
  add column max_image_usd numeric(12, 6) not null default 0;

alter table public.model_configs
  add constraint model_configs_max_output_tokens_positive check (max_output_tokens >= 1),
  add constraint model_configs_price_limits_nonnegative check (
    max_prompt_usd_per_million >= 0
    and max_completion_usd_per_million >= 0
    and max_image_usd >= 0
  );

comment on column public.model_configs.max_output_tokens is
  'Sent as max_tokens on chat completions. Upper bound on output tokens for one call.';

comment on column public.model_configs.max_prompt_usd_per_million is
  'Placeholder USD per million prompt tokens. Sent as provider.max_price.prompt.';

comment on column public.model_configs.max_completion_usd_per_million is
  'Placeholder USD per million completion tokens. Sent as provider.max_price.completion.';

comment on column public.model_configs.max_image_usd is
  'Placeholder USD per image. Sent as provider.max_price.image for image rows. Zero on text, video, and audio.';

comment on column public.model_configs.max_cost_usd is
  'US dollars. Hard ceiling for one call. The gateway refuses before OpenRouter when the worst case from the price limits would exceed it.';

update public.model_configs as config
set
  max_output_tokens = prices.max_output_tokens,
  max_prompt_usd_per_million = prices.prompt_price,
  max_completion_usd_per_million = prices.completion_price,
  max_image_usd = prices.image_price
from (
  values
    ('text', 'draft', 512, 3, 15, 0),
    ('text', 'standard', 2048, 8, 30, 0),
    ('text', 'best', 8192, 15, 75, 0),
    ('image', 'draft', 256, 2, 8, 0.03),
    ('image', 'standard', 512, 5, 20, 0.08),
    ('image', 'best', 1024, 10, 40, 0.20),
    ('video', 'draft', 256, 0, 0, 0),
    ('video', 'standard', 512, 0, 0, 0),
    ('video', 'best', 1024, 0, 0, 0),
    ('audio', 'draft', 256, 0, 0, 0),
    ('audio', 'standard', 512, 0, 0, 0),
    ('audio', 'best', 1024, 0, 0, 0)
) as prices(asset_type, quality_tier, max_output_tokens, prompt_price, completion_price, image_price)
where config.asset_type = prices.asset_type
  and config.quality_tier = prices.quality_tier;
