-- Global model routing config. Not user data, so there is no workspace_id.
-- Signed-in users can read. Only an app admin can write. The gateway will read
-- this table instead of a hard-coded model id.

create table public.model_configs (
  id uuid primary key default gen_random_uuid(),
  asset_type text not null,
  quality_tier text not null,
  model_id text not null,
  max_cost_usd numeric(12, 6) not null,
  enabled boolean not null default true,
  note text not null default 'Placeholder. Real model for this asset and tier is not chosen yet.',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint model_configs_asset_type_check check (asset_type in ('text', 'image', 'video', 'audio')),
  constraint model_configs_quality_tier_check check (quality_tier in ('draft', 'standard', 'best')),
  constraint model_configs_model_id_length check (
    model_id = btrim(model_id) and char_length(model_id) between 1 and 200
  ),
  constraint model_configs_max_cost_nonnegative check (max_cost_usd >= 0),
  constraint model_configs_note_length check (
    note = btrim(note) and char_length(note) between 1 and 280
  )
);

comment on table public.model_configs is
  'Which OpenRouter model serves an asset type and quality tier, and the most a single call may cost. Placeholder rows ship with the migration; the real picks are decided later.';

comment on column public.model_configs.model_id is
  'Public OpenRouter model id, for example openrouter/auto. Not a secret.';

comment on column public.model_configs.max_cost_usd is
  'US dollars. Ceiling for one call at this asset type and tier. Not the provider list price.';

comment on column public.model_configs.note is
  'Why this row exists. Placeholder rows say so until a real model is chosen.';

-- Disabled rows may keep older ids. At most one enabled row per asset and tier.
create unique index model_configs_one_enabled_per_asset_tier
  on public.model_configs (asset_type, quality_tier)
  where enabled;

create function private.set_model_config_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

revoke all on function private.set_model_config_updated_at() from public, anon, authenticated;

create trigger model_configs_set_updated_at
  before update on public.model_configs
  for each row
  execute function private.set_model_config_updated_at();

alter table public.model_configs enable row level security;

create policy model_configs_select_authenticated
  on public.model_configs
  for select
  to authenticated
  using (true);

create policy model_configs_insert_admin
  on public.model_configs
  for insert
  to authenticated
  with check ((select private.is_app_admin()));

create policy model_configs_update_admin
  on public.model_configs
  for update
  to authenticated
  using ((select private.is_app_admin()))
  with check ((select private.is_app_admin()));

create policy model_configs_delete_admin
  on public.model_configs
  for delete
  to authenticated
  using ((select private.is_app_admin()));

revoke all on table public.model_configs from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.model_configs to authenticated;
grant select, insert, update, delete on table public.model_configs to service_role;

-- PLACEHOLDER picks from the public OpenRouter catalog on 2026-12-03.
-- Text uses openrouter/auto. Video best repeats gemini-omni-1.2-flash because
-- that catalog listed only two video-output models. These are not the product choice.
insert into public.model_configs (asset_type, quality_tier, model_id, max_cost_usd, enabled, note)
values
  ('text', 'draft', 'openrouter/auto', 0.05, true, 'Placeholder. Real model for this asset and tier is not chosen yet.'),
  ('text', 'standard', 'openrouter/auto', 0.20, true, 'Placeholder. Real model for this asset and tier is not chosen yet.'),
  ('text', 'best', 'openrouter/auto', 1.00, true, 'Placeholder. Real model for this asset and tier is not chosen yet.'),
  ('image', 'draft', 'google/gemini-3.1-flash-lite-image', 0.05, true, 'Placeholder. Real model for this asset and tier is not chosen yet.'),
  ('image', 'standard', 'google/gemini-3.1-flash-image', 0.15, true, 'Placeholder. Real model for this asset and tier is not chosen yet.'),
  ('image', 'best', 'openai/gpt-5.4-image-2', 0.40, true, 'Placeholder. Real model for this asset and tier is not chosen yet.'),
  ('video', 'draft', 'google/gemini-omni-1.1-flash', 1.00, true, 'Placeholder. Real model for this asset and tier is not chosen yet.'),
  ('video', 'standard', 'google/gemini-omni-1.2-flash', 4.00, true, 'Placeholder. Real model for this asset and tier is not chosen yet.'),
  ('video', 'best', 'google/gemini-omni-1.2-flash', 12.00, true, 'Placeholder. Real model for this asset and tier is not chosen yet.'),
  ('audio', 'draft', 'openai/gpt-audio-mini', 0.05, true, 'Placeholder. Real model for this asset and tier is not chosen yet.'),
  ('audio', 'standard', 'openai/gpt-audio', 0.25, true, 'Placeholder. Real model for this asset and tier is not chosen yet.'),
  ('audio', 'best', 'google/lyria-3-pro-preview', 1.00, true, 'Placeholder. Real model for this asset and tier is not chosen yet.');
