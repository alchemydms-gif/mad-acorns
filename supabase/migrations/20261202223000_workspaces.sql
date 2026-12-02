-- Family workspaces, membership, and the generation ledger used later for spend caps.
-- The starter notes table is removed here: it had no workspace and was world-readable.

create schema if not exists private;

revoke all on schema private from public;
grant usage on schema private to authenticated;

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  monthly_spend_cap_usd numeric(12, 6) not null default 0,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint workspaces_name_length check (char_length(btrim(name)) between 1 and 80),
  constraint workspaces_monthly_spend_cap_nonnegative check (monthly_spend_cap_usd >= 0)
);

comment on table public.workspaces is
  'One family member''s room. monthly_spend_cap_usd is the hard calendar-month generation budget in US dollars. Zero refuses every spend until a cap is set.';

comment on column public.workspaces.monthly_spend_cap_usd is
  'US dollars. Compared with the sum of generations.cost_usd for the current UTC month.';

create table public.workspace_members (
  -- Deferred so the before-insert trigger can record the owner before this row exists.
  workspace_id uuid not null references public.workspaces (id) on delete cascade deferrable initially deferred,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member',
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id),
  constraint workspace_members_role_check check (role in ('owner', 'member'))
);

create index workspace_members_user_id_idx on public.workspace_members (user_id);

comment on table public.workspace_members is
  'Links a signed-in person to a workspace. Client inserts are not allowed; the creator trigger adds the owner, and invites later go through a private function.';

create table public.generations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  model_id text not null,
  prompt text not null,
  input_tokens integer,
  output_tokens integer,
  image_count integer,
  cost_usd numeric(12, 6) not null,
  created_at timestamptz not null default now(),
  constraint generations_model_id_length check (char_length(model_id) between 1 and 200),
  constraint generations_prompt_length check (char_length(prompt) between 1 and 100000),
  constraint generations_cost_nonnegative check (cost_usd >= 0),
  constraint generations_counts_nonnegative check (
    (input_tokens is null or input_tokens >= 0)
    and (output_tokens is null or output_tokens >= 0)
    and (image_count is null or image_count >= 0)
  )
);

create index generations_workspace_created_idx
  on public.generations (workspace_id, created_at);

comment on table public.generations is
  'Append-only spend ledger. The gateway will log model, prompt, token or image count, and cost here, then sum cost_usd for the month.';

-- Security definer so membership checks do not recurse through RLS.
-- private is not in the API schema list, so this is not a public RPC.
-- volatile so a membership row written earlier in the same command is visible.
-- insert ... returning checks this function, and stable would hide the new owner.
create function private.is_workspace_member(
  target_workspace_id uuid,
  allowed_roles text[] default null
)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.workspace_members
    where workspace_id = target_workspace_id
      and user_id = auth.uid()
      and (allowed_roles is null or role = any (allowed_roles))
  );
$$;

revoke all on function private.is_workspace_member(uuid, text[]) from public;
grant execute on function private.is_workspace_member(uuid, text[]) to authenticated;

create function private.add_workspace_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    insert into public.workspace_members (workspace_id, user_id, role)
    values (new.id, auth.uid(), 'owner');
  end if;
  return new;
end;
$$;

revoke all on function private.add_workspace_owner() from public, anon, authenticated;

create trigger workspaces_add_owner
  before insert on public.workspaces
  for each row
  execute function private.add_workspace_owner();

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.generations enable row level security;

create policy workspaces_select_member
  on public.workspaces
  for select
  to authenticated
  using (private.is_workspace_member(id));

create policy workspaces_insert_authenticated
  on public.workspaces
  for insert
  to authenticated
  with check (created_by = (select auth.uid()));

create policy workspaces_update_owner
  on public.workspaces
  for update
  to authenticated
  using (private.is_workspace_member(id, array['owner']))
  with check (private.is_workspace_member(id, array['owner']));

create policy workspace_members_select_member
  on public.workspace_members
  for select
  to authenticated
  using (private.is_workspace_member(workspace_id));

create policy generations_select_member
  on public.generations
  for select
  to authenticated
  using (private.is_workspace_member(workspace_id));

create policy generations_insert_member
  on public.generations
  for insert
  to authenticated
  with check (
    private.is_workspace_member(workspace_id)
    and user_id = (select auth.uid())
  );

-- security_invoker so the caller's workspace and generation policies apply.
-- Workspaces with no generations this month still appear, with spend 0.
create view public.workspace_monthly_spend
with (security_invoker = true) as
select
  w.id as workspace_id,
  w.monthly_spend_cap_usd,
  coalesce(sum(g.cost_usd), 0)::numeric(12, 6) as spend_usd
from public.workspaces w
left join public.generations g
  on g.workspace_id = w.id
  and g.created_at >= date_trunc('month', now())
  and g.created_at < date_trunc('month', now()) + interval '1 month'
group by w.id;

comment on view public.workspace_monthly_spend is
  'Current UTC month spend and cap for workspaces the caller belongs to. Missing row is not used; a new workspace shows spend 0.';

revoke all on table public.workspaces from public, anon, authenticated;
revoke all on table public.workspace_members from public, anon, authenticated;
revoke all on table public.generations from public, anon, authenticated;
revoke all on table public.workspace_monthly_spend from public, anon, authenticated;

grant select, insert on table public.workspaces to authenticated;
grant update (name, monthly_spend_cap_usd) on table public.workspaces to authenticated;
grant select on table public.workspace_members to authenticated;
grant select, insert on table public.generations to authenticated;
grant select on table public.workspace_monthly_spend to authenticated;

drop table public.notes;
