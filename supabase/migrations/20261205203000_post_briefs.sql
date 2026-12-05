-- The working brief for the open capture, plus each version the model writes.
-- One working row per post. A new version is kept when the person asks to see
-- the brief or skips to it. Older versions stay.
-- Shaping answers live on the working row. The version body is the brief.
-- Safe to run more than once.

create table if not exists public.post_briefs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  post_input_id uuid not null references public.post_inputs (id) on delete cascade,
  post_idea_id uuid not null references public.post_ideas (id) on delete cascade,
  step text not null default 'handles',
  answers jsonb not null default '{}'::jsonb,
  version integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint post_briefs_step_check check (step in ('handles', 'tone', 'type', 'look', 'details', 'saved')),
  constraint post_briefs_version_check check (version >= 0 and version <= 1000),
  constraint post_briefs_answers_object check (jsonb_typeof(answers) = 'object'),
  constraint post_briefs_answers_size check (char_length(answers::text) <= 8000),
  constraint post_briefs_one_per_input unique (post_input_id)
);

comment on table public.post_briefs is
  'The in-progress brief for one open post. Step is which shaping screen they are on. Version counts saved briefs.';

comment on column public.post_briefs.answers is
  'Choices from the five shaping screens. The person''s choices win over a model fill.';

comment on column public.post_briefs.post_idea_id is
  'The idea they picked with Use this. Changing the idea starts the answers over. Older versions stay.';

create table if not exists public.post_brief_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  post_brief_id uuid not null references public.post_briefs (id) on delete cascade,
  post_input_id uuid not null references public.post_inputs (id) on delete cascade,
  post_idea_id uuid not null references public.post_ideas (id) on delete cascade,
  version integer not null,
  body jsonb not null,
  created_at timestamptz not null default now(),
  constraint post_brief_versions_version_check check (version >= 1 and version <= 1000),
  constraint post_brief_versions_body_object check (jsonb_typeof(body) = 'object'),
  constraint post_brief_versions_body_size check (char_length(body::text) <= 20000),
  constraint post_brief_versions_key unique (post_brief_id, version)
);

comment on table public.post_brief_versions is
  'One saved creative brief. A new row is added each time the brief is written. Rows are not edited.';

comment on column public.post_brief_versions.body is
  'The brief: picked idea, inspiration, handles and learned style, tones, post type, look, and the optional extras.';

create index if not exists post_briefs_workspace_idx
  on public.post_briefs (workspace_id, updated_at desc);

create index if not exists post_brief_versions_brief_idx
  on public.post_brief_versions (post_brief_id, version desc);

create or replace function private.set_post_brief_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

revoke all on function private.set_post_brief_updated_at() from public, anon, authenticated;

drop trigger if exists post_briefs_set_updated_at on public.post_briefs;
create trigger post_briefs_set_updated_at
  before update on public.post_briefs
  for each row
  execute function private.set_post_brief_updated_at();

create or replace function private.guard_post_brief()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (
    new.workspace_id is distinct from old.workspace_id
    or new.post_input_id is distinct from old.post_input_id
    or new.version < old.version
  ) then
    raise exception 'A brief stays on the post it was started for'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.post_inputs
    where id = new.post_input_id
      and workspace_id = new.workspace_id
      and status = 'open'
  ) then
    raise exception 'A brief belongs to an open post in the same workspace'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.post_ideas
    where id = new.post_idea_id
      and workspace_id = new.workspace_id
      and post_input_id = new.post_input_id
  ) then
    raise exception 'A brief belongs to an idea in the same workspace'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_post_brief() from public, anon, authenticated;

drop trigger if exists post_briefs_guard on public.post_briefs;
create trigger post_briefs_guard
  before insert or update on public.post_briefs
  for each row
  execute function private.guard_post_brief();

create or replace function private.guard_post_brief_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op <> 'INSERT' then
    raise exception 'A saved brief version cannot be changed'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.post_briefs
    where id = new.post_brief_id
      and workspace_id = new.workspace_id
      and post_input_id = new.post_input_id
  ) then
    raise exception 'A brief version belongs to a brief in the same workspace'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.post_ideas
    where id = new.post_idea_id
      and workspace_id = new.workspace_id
      and post_input_id = new.post_input_id
  ) then
    raise exception 'A brief version belongs to an idea in the same workspace'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_post_brief_version() from public, anon, authenticated;

drop trigger if exists post_brief_versions_guard on public.post_brief_versions;
create trigger post_brief_versions_guard
  before insert or update on public.post_brief_versions
  for each row
  execute function private.guard_post_brief_version();

alter table public.post_briefs enable row level security;
alter table public.post_brief_versions enable row level security;

drop policy if exists post_briefs_select_member on public.post_briefs;
create policy post_briefs_select_member
  on public.post_briefs
  for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_briefs_insert_member on public.post_briefs;
create policy post_briefs_insert_member
  on public.post_briefs
  for insert
  to authenticated
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_briefs_update_member on public.post_briefs;
create policy post_briefs_update_member
  on public.post_briefs
  for update
  to authenticated
  using ((select private.is_workspace_member(workspace_id)))
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_brief_versions_select_member on public.post_brief_versions;
create policy post_brief_versions_select_member
  on public.post_brief_versions
  for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_brief_versions_insert_member on public.post_brief_versions;
create policy post_brief_versions_insert_member
  on public.post_brief_versions
  for insert
  to authenticated
  with check ((select private.is_workspace_member(workspace_id)));

revoke all on table public.post_briefs from public, anon, authenticated;
grant select, insert, update on table public.post_briefs to authenticated;

revoke all on table public.post_brief_versions from public, anon, authenticated;
grant select, insert on table public.post_brief_versions to authenticated;
