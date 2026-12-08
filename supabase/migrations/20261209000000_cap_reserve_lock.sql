-- One locked step reserves a workspace's monthly cap before a paid call.
-- The previous app reads workspace_monthly_spend, then calls the model, then
-- inserts generations. That view, that insert, and every existing grant stay,
-- so this file is safe to run before the new app is deployed.
-- Safe to run more than once.

create table if not exists public.spend_holds (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  kind text not null,
  ceiling_usd numeric(12, 6) not null,
  status text not null default 'open',
  settled_usd numeric(12, 6),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '15 minutes'),
  closed_at timestamptz,
  constraint spend_holds_kind_check check (kind ~ '^[a-z0-9_]{1,40}$'),
  constraint spend_holds_ceiling_nonnegative check (ceiling_usd >= 0),
  constraint spend_holds_settled_nonnegative check (settled_usd is null or settled_usd >= 0),
  constraint spend_holds_status_check check (status in ('open', 'settled', 'released'))
);

comment on table public.spend_holds is
  'A short reservation against one workspace''s monthly cap. Open rows count until they are settled, released, or 15 minutes old. Settled spend still lives on generations.';

comment on column public.spend_holds.ceiling_usd is
  'Worst-case US dollars held before the provider call. Not the logged charge.';

comment on column public.spend_holds.expires_at is
  'An open hold at or after this time does not count toward the cap. The next reserve_spend for the workspace marks it released.';

comment on column public.spend_holds.settled_usd is
  'The real charge recorded when the hold was settled. Null while the hold is open or released.';

create index if not exists spend_holds_open_workspace_idx
  on public.spend_holds (workspace_id)
  where status = 'open';

alter table public.spend_holds enable row level security;

revoke all on table public.spend_holds from public, anon, authenticated, service_role;
grant select on table public.spend_holds to service_role;
grant update (expires_at) on table public.spend_holds to service_role;

-- No policy for anon or authenticated. They cannot read or write holds.
-- The service role is the gateway. It reserves through the functions below.
drop policy if exists spend_holds_service_select on public.spend_holds;
create policy spend_holds_service_select
  on public.spend_holds
  for select
  to service_role
  using (true);

drop policy if exists spend_holds_service_update on public.spend_holds;
create policy spend_holds_service_update
  on public.spend_holds
  for update
  to service_role
  using (true)
  with check (true);

comment on column public.workspaces.monthly_spend_cap_usd is
  'US dollars for the current UTC month. reserve_spend locks this row, then compares the cap with generations.cost_usd plus open spend holds.';

comment on view public.workspace_monthly_spend is
  'Current UTC month settled spend and cap for workspaces the caller belongs to. Open holds are not included. Paid calls use reserve_spend, which adds those holds.';

-- True for the gateway's service role, or for a signed-in member reserving as themselves.
create or replace function private.spend_caller_allowed(
  target_workspace_id uuid,
  target_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce(auth.role(), '') = 'service_role'
    or (
      auth.uid() is not null
      and target_user_id is not distinct from auth.uid()
      and private.is_workspace_member(target_workspace_id)
    );
$$;

revoke all on function private.spend_caller_allowed(uuid, uuid) from public, anon, authenticated, service_role;

-- The owner is not always a superuser. Security definer still needs execute
-- on this helper after the revoke above. Callers do not.
do $$
begin
  execute format(
    'grant execute on function private.spend_caller_allowed(uuid, uuid) to %I',
    current_user
  );
end
$$;

create or replace function public.reserve_spend(
  p_workspace_id uuid,
  p_ceiling_usd numeric,
  p_kind text,
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cap_usd numeric(12, 6);
  spent_usd numeric(12, 6);
  held_usd numeric(12, 6);
  ceiling_usd numeric(12, 6);
  new_id uuid;
begin
  if p_workspace_id is null
     or p_user_id is null
     or p_ceiling_usd is null
     or p_ceiling_usd < 0
     or p_ceiling_usd > 999999
     or p_kind is null
     or p_kind !~ '^[a-z0-9_]{1,40}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  if not private.spend_caller_allowed(p_workspace_id, p_user_id) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  if not exists (select 1 from auth.users where id = p_user_id) then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  select w.monthly_spend_cap_usd
    into cap_usd
  from public.workspaces w
  where w.id = p_workspace_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'missing');
  end if;

  -- A crashed call must not block the cap. Fifteen minutes is the cutoff.
  -- Rows older than that stop counting here, and are marked released while
  -- this workspace lock is held.
  update public.spend_holds
  set status = 'released',
      closed_at = pg_catalog.now()
  where workspace_id = p_workspace_id
    and status = 'open'
    and expires_at <= pg_catalog.now();

  select coalesce(sum(g.cost_usd), 0)
    into spent_usd
  from public.generations g
  where g.workspace_id = p_workspace_id
    and g.created_at >= date_trunc('month', pg_catalog.now())
    and g.created_at < date_trunc('month', pg_catalog.now()) + interval '1 month';

  select coalesce(sum(h.ceiling_usd), 0)
    into held_usd
  from public.spend_holds h
  where h.workspace_id = p_workspace_id
    and h.status = 'open'
    and h.expires_at > pg_catalog.now();

  ceiling_usd := round(p_ceiling_usd, 6);

  if cap_usd = 0 or spent_usd + held_usd + ceiling_usd > cap_usd then
    return jsonb_build_object(
      'ok', false,
      'code', 'cap',
      'cap_usd', cap_usd,
      'spent_usd', spent_usd,
      'held_usd', held_usd,
      'ceiling_usd', ceiling_usd
    );
  end if;

  insert into public.spend_holds (
    workspace_id,
    user_id,
    kind,
    ceiling_usd,
    expires_at
  )
  values (
    p_workspace_id,
    p_user_id,
    p_kind,
    ceiling_usd,
    pg_catalog.now() + interval '15 minutes'
  )
  returning id into new_id;

  return jsonb_build_object(
    'ok', true,
    'hold_id', new_id,
    'code', 'reserved',
    'cap_usd', cap_usd,
    'spent_usd', spent_usd,
    'held_usd', held_usd,
    'ceiling_usd', ceiling_usd
  );
end;
$$;

comment on function public.reserve_spend(uuid, numeric, text, uuid) is
  'Locks the workspace, refuses when this month''s settled spend plus open holds plus this ceiling would pass the cap, otherwise inserts a 15-minute hold. Returns jsonb, never a cap exception. A hold with expires_at in the past does not count.';

revoke all on function public.reserve_spend(uuid, numeric, text, uuid) from public, anon;
grant execute on function public.reserve_spend(uuid, numeric, text, uuid) to authenticated, service_role;

create or replace function public.settle_spend(
  p_hold_id uuid,
  p_cost_usd numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  hold public.spend_holds%rowtype;
begin
  if p_hold_id is null or p_cost_usd is null or p_cost_usd < 0 or p_cost_usd > 999999 then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  select *
    into hold
  from public.spend_holds
  where id = p_hold_id;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'missing');
  end if;

  if not private.spend_caller_allowed(hold.workspace_id, hold.user_id) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  -- Same lock order as reserve_spend: workspace, then the hold.
  perform 1
  from public.workspaces
  where id = hold.workspace_id
  for update;

  select *
    into hold
  from public.spend_holds
  where id = p_hold_id
  for update;

  if hold.status = 'settled' then
    return jsonb_build_object('ok', true, 'code', 'settled', 'hold_id', hold.id);
  end if;

  if hold.status <> 'open' then
    return jsonb_build_object('ok', false, 'code', hold.status, 'hold_id', hold.id);
  end if;

  update public.spend_holds
  set status = 'settled',
      settled_usd = round(p_cost_usd, 6),
      closed_at = pg_catalog.now()
  where id = hold.id;

  return jsonb_build_object(
    'ok', true,
    'code', 'settled',
    'hold_id', hold.id,
    'settled_usd', round(p_cost_usd, 6)
  );
end;
$$;

comment on function public.settle_spend(uuid, numeric) is
  'Marks an open hold settled at the real cost so it stops counting. The generations row is the settled spend. Settling twice is a no-op.';

revoke all on function public.settle_spend(uuid, numeric) from public, anon, authenticated;
grant execute on function public.settle_spend(uuid, numeric) to service_role;

create or replace function public.release_spend(p_hold_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  hold public.spend_holds%rowtype;
begin
  if p_hold_id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  select *
    into hold
  from public.spend_holds
  where id = p_hold_id;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'missing');
  end if;

  if not private.spend_caller_allowed(hold.workspace_id, hold.user_id) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  perform 1
  from public.workspaces
  where id = hold.workspace_id
  for update;

  select *
    into hold
  from public.spend_holds
  where id = p_hold_id
  for update;

  if hold.status = 'released' then
    return jsonb_build_object('ok', true, 'code', 'released', 'hold_id', hold.id);
  end if;

  if hold.status <> 'open' then
    return jsonb_build_object('ok', false, 'code', hold.status, 'hold_id', hold.id);
  end if;

  update public.spend_holds
  set status = 'released',
      closed_at = pg_catalog.now()
  where id = hold.id;

  return jsonb_build_object('ok', true, 'code', 'released', 'hold_id', hold.id);
end;
$$;

comment on function public.release_spend(uuid) is
  'Drops an open hold when the call does not charge. Releasing twice is a no-op. A settled hold is left settled.';

revoke all on function public.release_spend(uuid) from public, anon, authenticated;
grant execute on function public.release_spend(uuid) to service_role;

do $$
begin
  if to_regprocedure('public.reserve_spend(uuid, numeric, text, uuid)') is null then
    raise exception 'reserve_spend was not created';
  end if;
  if to_regprocedure('public.settle_spend(uuid, numeric)') is null then
    raise exception 'settle_spend was not created';
  end if;
  if to_regprocedure('public.release_spend(uuid)') is null then
    raise exception 'release_spend was not created';
  end if;
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'spend_holds'
      and column_name = 'expires_at'
  ) then
    raise exception 'spend_holds.expires_at is missing';
  end if;
end
$$;
