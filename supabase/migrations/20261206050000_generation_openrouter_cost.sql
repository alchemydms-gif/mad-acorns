-- Stores the OpenRouter generation id and whether cost_usd is the charge
-- OpenRouter reported. ceiling_usd is the model row's ceiling for that call.
-- cost_usd stays the amount counted toward the monthly cap.
-- When OpenRouter reports a cost, cost_usd is that charge and cost_is_actual is true.
-- When it does not, cost_usd is the estimate reserved before the call and
-- cost_is_actual is false. The screen says so.
-- Older rows keep their cost_usd. Their new columns stay null, so History does
-- not call those amounts a measured OpenRouter charge and shows no OpenRouter id.
-- Adds columns only. Does not delete rows. Safe to run more than once.

alter table public.generations
  add column if not exists provider_generation_id text;

alter table public.generations
  add column if not exists ceiling_usd numeric(12, 6);

alter table public.generations
  add column if not exists cost_is_actual boolean;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'generations_provider_generation_id_check'
      and conrelid = 'public.generations'::regclass
  ) then
    alter table public.generations
      add constraint generations_provider_generation_id_check
      check (
        provider_generation_id is null
        or (
          provider_generation_id = btrim(provider_generation_id)
          and provider_generation_id ~ '^gen-[0-9A-Za-z-]{1,120}$'
        )
      );
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'generations_ceiling_nonnegative'
      and conrelid = 'public.generations'::regclass
  ) then
    alter table public.generations
      add constraint generations_ceiling_nonnegative
      check (ceiling_usd is null or ceiling_usd >= 0);
  end if;
end
$$;

comment on column public.generations.provider_generation_id is
  'OpenRouter generation id (gen-...) for this call. Null on rows written before this column. Used to match the OpenRouter Activity page. Not an API key.';

comment on column public.generations.ceiling_usd is
  'The model row ceiling for this call, in US dollars. Not the logged charge. Null on rows written before this column.';

comment on column public.generations.cost_is_actual is
  'True when cost_usd is the charge OpenRouter reported. False when cost_usd is the reserved estimate because OpenRouter omitted the cost. Null on rows written before this column.';

comment on column public.generations.cost_usd is
  'US dollars counted toward the monthly cap. The OpenRouter charge when cost_is_actual is true. The reserved estimate when cost_is_actual is false.';

-- Reading a generation stays limited to members of its workspace.
drop policy if exists generations_select_member on public.generations;
create policy generations_select_member
  on public.generations
  for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));
