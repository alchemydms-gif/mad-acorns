-- Invite list for magic-link sign-in. Public sign-up stays off.
-- Clients cannot read or write this table. The local invite script uses the service role.

create table public.invites (
  email text primary key,
  workspace_id uuid references public.workspaces (id) on delete cascade,
  workspace_name text,
  role text not null default 'member',
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  constraint invites_email_normalized check (
    email = lower(email)
    and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  ),
  constraint invites_role_check check (role in ('owner', 'member')),
  constraint invites_workspace_name_length check (
    workspace_name is null or char_length(btrim(workspace_name)) between 1 and 80
  ),
  constraint invites_one_target check (num_nonnulls(workspace_id, workspace_name) = 1)
);

comment on table public.invites is
  'Who may receive a magic link, and which workspace they should land in. A name creates their own workspace. An id adds them to one that already exists.';

alter table public.invites enable row level security;

revoke all on table public.invites from public, anon, authenticated;
grant select, insert, update on table public.invites to service_role;

create function public.email_is_invited(target_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.invites
    where email = lower(btrim(coalesce(target_email, '')))
  );
$$;

revoke all on function public.email_is_invited(text) from public;
grant execute on function public.email_is_invited(text) to anon, authenticated;

-- Places an invited auth user in the workspace named on their invite.
-- Signup is disabled, so the invite script creates the user, then calls this.
create function public.provision_invited_user(target_user uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  user_email text;
  invite public.invites%rowtype;
  workspace uuid;
begin
  select email into user_email from auth.users where id = target_user;
  if user_email is null then
    raise exception 'No such user' using errcode = 'P0002';
  end if;

  select * into invite from public.invites where email = lower(user_email);
  if not found then
    raise exception 'This email is not invited' using errcode = '42501';
  end if;

  if invite.workspace_id is not null then
    workspace := invite.workspace_id;
    insert into public.workspace_members (workspace_id, user_id, role)
    values (workspace, target_user, invite.role)
    on conflict do nothing;
  else
    select id into workspace
    from public.workspaces
    where created_by = target_user and name = btrim(invite.workspace_name)
    limit 1;

    if workspace is null then
      insert into public.workspaces (name, created_by)
      values (btrim(invite.workspace_name), target_user)
      returning id into workspace;
    end if;

    insert into public.workspace_members (workspace_id, user_id, role)
    values (workspace, target_user, 'owner')
    on conflict do nothing;
  end if;

  update public.invites
  set accepted_at = coalesce(accepted_at, now())
  where email = invite.email;

  return workspace;
end;
$$;

revoke all on function public.provision_invited_user(uuid) from public, anon, authenticated;
grant execute on function public.provision_invited_user(uuid) to service_role;
