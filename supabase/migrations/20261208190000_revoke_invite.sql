-- Taking an invite back also removes that person from the workspace.
-- Spend rows and workspace content stay. The sign-in account is deleted only
-- when they no longer belong to any workspace.
-- Does not change public.email_is_invited.
-- Safe to run more than once.

-- Decisions for every reference to auth.users:
-- generations.user_id: was ON DELETE CASCADE and NOT NULL. Now nullable and
--   ON DELETE SET NULL. The row is the spend ledger. Deleting a sign-in
--   account must not change cost_usd or remove the row.
-- workspaces.created_by: already ON DELETE SET NULL. The workspace stays.
--   A null creator is a removed member.
-- workspace_members.user_id: stays NOT NULL and ON DELETE CASCADE. A membership
--   is access, not content. Revoke deletes the one row for this invite first.
--   The account is deleted only when no memberships remain, so this cascade
--   does not remove anyone else's access.
-- app_admins.user_id: stays ON DELETE CASCADE. The admin flag is not spend and
--   not workspace content. It goes away with the sign-in account.
-- invites: no user column. Revoke deletes the invite row itself.
-- handles, handle_example_screenshots: no auth.users column. Files and rows stay.
-- post_inputs, post_inspirations, post_input_drafts: no auth.users column. They stay.
-- post_idea_sets, post_ideas, post_briefs, post_brief_versions: no auth.users column.
-- post_drafts, post_draft_captions, post_draft_caption_takes, post_draft_pictures:
--   no auth.users column. Drafts stay.
-- workspace_logos, workspace_logo_files: no auth.users column. Logos stay.
-- model_configs, app_settings: no auth.users column.
-- storage.objects.owner and storage.buckets.owner: this Supabase already
--   dropped the foreign key to auth.users. owner_id is text and has no
--   foreign key. postgres does not own the storage tables, so this migration
--   does not alter them. It stops if a storage foreign key to auth.users is
--   still there, because that could delete files or block the account delete.
--   Files stay with the workspace.
-- auth identities, sessions, and refresh tokens are the sign-in account. They
--   go away with the user on purpose.

alter table public.generations alter column user_id drop not null;

do $$
declare
  constraint_name text;
begin
  select con.conname into constraint_name
  from pg_constraint con
  join pg_attribute att
    on att.attrelid = con.conrelid
   and att.attnum = any (con.conkey)
   and not att.attisdropped
  where con.conrelid = 'public.generations'::regclass
    and con.contype = 'f'
    and att.attname = 'user_id'
  limit 1;

  if constraint_name is not null then
    execute format('alter table public.generations drop constraint %I', constraint_name);
  end if;
end
$$;

alter table public.generations
  add constraint generations_user_id_fkey
  foreign key (user_id) references auth.users (id) on delete set null;

comment on column public.generations.user_id is
  'Who made the call. Null when that sign-in account was removed. The cost stays on the workspace.';

do $$
declare
  bad text;
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'generations'
      and column_name = 'user_id'
      and is_nullable = 'NO'
  ) then
    raise exception 'generations.user_id must allow null so a removed member does not take the spend row with them';
  end if;

  if not exists (
    select 1
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_attribute att
      on att.attrelid = c.oid
     and att.attnum = any (con.conkey)
     and not att.attisdropped
    where c.oid = 'public.generations'::regclass
      and att.attname = 'user_id'
      and con.contype = 'f'
      and con.confdeltype = 'n'
  ) then
    raise exception 'generations.user_id must be ON DELETE SET NULL';
  end if;

  if not exists (
    select 1
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_attribute att
      on att.attrelid = c.oid
     and att.attnum = any (con.conkey)
     and not att.attisdropped
    where c.oid = 'public.workspaces'::regclass
      and att.attname = 'created_by'
      and con.contype = 'f'
      and con.confdeltype = 'n'
  ) then
    raise exception 'workspaces.created_by must stay ON DELETE SET NULL';
  end if;

  select string_agg(format('%I.%I', n.nspname, c.relname), ', ' order by n.nspname, c.relname)
  into bad
  from pg_constraint con
  join pg_class c on c.oid = con.conrelid
  join pg_namespace n on n.oid = c.relnamespace
  where con.contype = 'f'
    and con.confrelid = 'auth.users'::regclass
    and con.confdeltype = 'c'
    and n.nspname in ('public', 'storage')
    and not (n.nspname = 'public' and c.relname in ('workspace_members', 'app_admins'));

  if bad is not null then
    raise exception 'These tables would delete workspace content when a sign-in account is deleted: %', bad;
  end if;

  select string_agg(format('%I.%I', n.nspname, c.relname), ', ' order by n.nspname, c.relname)
  into bad
  from pg_constraint con
  join pg_class c on c.oid = con.conrelid
  join pg_namespace n on n.oid = c.relnamespace
  where con.contype = 'f'
    and con.confrelid = 'auth.users'::regclass
    and n.nspname = 'storage';

  if bad is not null then
    raise exception 'storage still references auth.users (%). Files must stay when a sign-in account is removed.', bad;
  end if;
end
$$;

-- Service role only, same as provision_invited_user. The SQL editor on the
-- hosted project runs as postgres and can call it. The local script uses the
-- local service role. No new key.
create or replace function public.revoke_invite(target_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized text;
  invite public.invites%rowtype;
  have_invite boolean;
  found_user uuid;
  found_workspace uuid;
  member_role text;
  owner_count integer;
  removed_membership boolean := false;
  remaining integer;
  account_state text;
  membership_state text;
  message text;
begin
  normalized := lower(btrim(coalesce(target_email, '')));
  if normalized !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
     or char_length(normalized) > 320 then
    raise exception 'Enter an email address.'
      using errcode = '22023';
  end if;

  select * into invite
  from public.invites
  where email = normalized
  for update;
  have_invite := found;

  found_user := null;
  select id into found_user
  from auth.users
  where lower(email) = normalized
  order by created_at
  limit 1
  for update;
  if not found then
    found_user := null;
  end if;

  if not have_invite then
    if found_user is null then
      return jsonb_build_object(
        'invite', 'already_gone',
        'membership', 'none',
        'account', 'already_gone',
        'message', 'Invite already gone. No membership removed. Sign-in account already gone.'
      );
    end if;

    select count(*) into remaining
    from public.workspace_members
    where user_id = found_user;

    if remaining > 0 then
      return jsonb_build_object(
        'invite', 'already_gone',
        'membership', 'none',
        'account', 'kept',
        'message', 'Invite already gone. No membership removed. Sign-in account kept because this person still belongs to a workspace.'
      );
    end if;

    return jsonb_build_object(
      'invite', 'already_gone',
      'membership', 'none',
      'account', 'kept',
      'message', 'Invite already gone. No membership removed. Sign-in account kept.'
    );
  end if;

  found_workspace := null;
  if invite.workspace_id is not null then
    found_workspace := invite.workspace_id;
  elsif found_user is not null then
    select w.id into found_workspace
    from public.workspaces w
    where w.created_by = found_user
      and w.name = btrim(invite.workspace_name)
    order by w.created_at
    limit 1;

    if found_workspace is null then
      select wm.workspace_id into found_workspace
      from public.workspace_members wm
      join public.workspaces w on w.id = wm.workspace_id
      where wm.user_id = found_user
        and w.name = btrim(invite.workspace_name)
      order by wm.created_at
      limit 1;
    end if;

    if found_workspace is null then
      select count(*) into owner_count
      from public.workspace_members wm
      join public.workspaces w on w.id = wm.workspace_id
      where wm.user_id = found_user
        and wm.role = 'owner'
        and w.created_by = found_user;

      if owner_count > 1 then
        raise exception 'This invite no longer matches one workspace. Nothing was removed.'
          using errcode = 'P0001';
      elsif owner_count = 1 then
        select wm.workspace_id into found_workspace
        from public.workspace_members wm
        join public.workspaces w on w.id = wm.workspace_id
        where wm.user_id = found_user
          and wm.role = 'owner'
          and w.created_by = found_user
        limit 1;
      end if;
    end if;
  end if;

  if found_workspace is not null then
    perform 1
    from public.workspace_members
    where workspace_id = found_workspace
    for update;

    if found_user is not null then
      select role into member_role
      from public.workspace_members
      where workspace_id = found_workspace
        and user_id = found_user;

      if member_role = 'owner' then
        select count(*) into owner_count
        from public.workspace_members
        where workspace_id = found_workspace
          and role = 'owner';
        if owner_count < 2 then
          raise exception 'Can''t remove the last owner of this workspace. Add another owner, then take the invite back.'
            using errcode = '42501';
        end if;
      end if;
    end if;
  end if;

  delete from public.invites where email = normalized;

  if found_workspace is not null and found_user is not null then
    delete from public.workspace_members
    where workspace_id = found_workspace
      and user_id = found_user;
    removed_membership := found;
  end if;

  membership_state := case when removed_membership then 'removed' else 'none' end;

  if found_user is null then
    account_state := 'none';
    message := 'Invite removed. No membership to remove. No sign-in account.';
  else
    select count(*) into remaining
    from public.workspace_members
    where user_id = found_user;

    if remaining > 0 then
      account_state := 'kept';
      message := 'Invite removed. '
        || case when removed_membership then 'Membership removed. ' else 'No membership to remove. ' end
        || 'Sign-in account kept because this person still belongs to another workspace.';
    else
      delete from auth.users where id = found_user;
      account_state := 'deleted';
      message := 'Invite removed. '
        || case when removed_membership then 'Membership removed. ' else 'No membership to remove. ' end
        || 'Sign-in account deleted.';
    end if;
  end if;

  return jsonb_build_object(
    'invite', 'removed',
    'membership', membership_state,
    'account', account_state,
    'message', message
  );
end;
$$;

revoke all on function public.revoke_invite(text) from public, anon, authenticated;
grant execute on function public.revoke_invite(text) to service_role;

comment on function public.revoke_invite(text) is
  'Removes an invite, the membership for that workspace, and the sign-in account when no other workspace remains. Refuses the last owner. Spend rows stay.';
