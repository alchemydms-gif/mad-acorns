-- Only an app admin may create a workspace or change its monthly cap.
-- The generation ledger is insertable by the service role (the gateway), not by users.

create table public.app_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

comment on table public.app_admins is
  'The owner of the app. Clients cannot insert rows. Bootstrap uses the local service role or a superuser SQL session, never a committed secret.';

alter table public.app_admins enable row level security;

create policy app_admins_select_self
  on public.app_admins
  for select
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.app_admins from public, anon, authenticated;
grant select on table public.app_admins to authenticated;
grant select, insert, delete on table public.app_admins to service_role;

create function private.is_app_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.app_admins
    where user_id = (select auth.uid())
  );
$$;

revoke all on function private.is_app_admin() from public, anon;
grant execute on function private.is_app_admin() to authenticated;

-- Postgres applies the select policy to updates as well. An admin who is not a
-- member still has to be able to see a workspace row in order to change its cap.
-- Generation rows stay member-only, so this does not open the spend ledger.
drop policy workspaces_select_member on public.workspaces;

create policy workspaces_select_member
  on public.workspaces
  for select
  to authenticated
  using (
    (select private.is_workspace_member(id))
    or (select private.is_app_admin())
  );

drop policy workspaces_insert_authenticated on public.workspaces;

create policy workspaces_insert_admin
  on public.workspaces
  for insert
  to authenticated
  with check (
    created_by = (select auth.uid())
    and (select private.is_app_admin())
  );

drop policy workspaces_update_owner on public.workspaces;

-- Owners may rename their workspace. Admins may update any workspace, which is
-- how a cap change reaches a room the admin is not a member of. The trigger
-- below is what stops an owner from changing the cap: row policies cannot
-- tell columns apart.
create policy workspaces_update_owner_or_admin
  on public.workspaces
  for update
  to authenticated
  using (
    (select private.is_workspace_member(id, array['owner']))
    or (select private.is_app_admin())
  )
  with check (
    (select private.is_workspace_member(id, array['owner']))
    or (select private.is_app_admin())
  );

create function private.reject_cap_change_unless_admin()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.monthly_spend_cap_usd is distinct from old.monthly_spend_cap_usd
     and coalesce(auth.role(), '') is distinct from 'service_role'
     and current_user not in ('postgres', 'supabase_admin')
     and not (select private.is_app_admin()) then
    raise exception 'Only an app admin can change the monthly spend cap'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.reject_cap_change_unless_admin() from public, anon, authenticated;

create trigger workspaces_cap_admin_only
  before update of monthly_spend_cap_usd on public.workspaces
  for each row
  execute function private.reject_cap_change_unless_admin();

drop policy generations_insert_member on public.generations;

revoke insert, update, delete on table public.generations from public, anon, authenticated;
grant select on table public.generations to authenticated;
grant select, insert on table public.generations to service_role;

comment on table public.generations is
  'Append-only spend ledger. Only the service role, used by the server-side gateway, inserts rows. Members can read their own workspace.';
