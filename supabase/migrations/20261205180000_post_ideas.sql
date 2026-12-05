-- Ideas pitched from the open "What's on your mind?" capture.
-- A new set is added when someone asks again. Older sets stay so
-- "inspire me" can draw on ideas that were not picked.
-- Fetch results for links are stored as notices on the set. link_readable
-- stays false only for social sites, and null for articles, because a failed
-- fetch is not the same thing as a site we refuse to read.
-- Safe to run more than once.

create table if not exists public.post_idea_sets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  post_input_id uuid not null references public.post_inputs (id) on delete cascade,
  mode text not null,
  steer text not null default '',
  notices text not null default '',
  image_count integer not null,
  link_count integer not null,
  created_at timestamptz not null default now(),
  constraint post_idea_sets_mode_check check (mode in ('shared', 'inspire')),
  constraint post_idea_sets_steer_length check (char_length(steer) <= 280),
  constraint post_idea_sets_notices_length check (char_length(notices) <= 2000),
  constraint post_idea_sets_counts_check check (
    image_count between 0 and 8 and link_count between 0 and 8
  )
);

comment on table public.post_idea_sets is
  'One pitch of ideas for the open capture. The newest set is what the screen shows. Older sets stay for inspiration later.';

comment on column public.post_idea_sets.notices is
  'Plain sentences about links that were skipped or could not be read. Empty when every article was read.';

comment on column public.post_inspirations.link_readable is
  'False for a social site that is never fetched. Null for an article. The read or the failure is written on the idea set, not stored as true here.';

create table if not exists public.post_ideas (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  post_input_id uuid not null references public.post_inputs (id) on delete cascade,
  set_id uuid not null references public.post_idea_sets (id) on delete cascade,
  position integer not null,
  title text not null,
  hook text not null,
  reason text not null,
  source text not null,
  remix text not null default '',
  picked boolean not null default false,
  created_at timestamptz not null default now(),
  constraint post_ideas_position_check check (position between 1 and 5),
  constraint post_ideas_title_length check (
    char_length(title) between 1 and 120 and title = btrim(title)
  ),
  constraint post_ideas_hook_length check (
    char_length(hook) between 1 and 280 and hook = btrim(hook)
  ),
  constraint post_ideas_reason_length check (
    char_length(reason) between 1 and 400 and reason = btrim(reason)
  ),
  constraint post_ideas_source_length check (
    char_length(source) between 1 and 80 and source = btrim(source)
  ),
  constraint post_ideas_remix_length check (char_length(remix) <= 280),
  constraint post_ideas_set_position_key unique (set_id, position)
);

comment on table public.post_ideas is
  'One pitched idea: a name, a hook, a one-line why, and a tag for what it came from.';

comment on column public.post_ideas.picked is
  'True when the person chose this idea. Shaping the post is a later step.';

create index if not exists post_idea_sets_input_idx
  on public.post_idea_sets (post_input_id, created_at desc);

create index if not exists post_ideas_workspace_idx
  on public.post_ideas (workspace_id, created_at desc);

create unique index if not exists post_ideas_one_picked
  on public.post_ideas (post_input_id)
  where picked;

create or replace function private.guard_post_idea_set()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (
    new.workspace_id is distinct from old.workspace_id
    or new.post_input_id is distinct from old.post_input_id
  ) then
    raise exception 'An idea set stays on the capture it was made for'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.post_inputs
    where id = new.post_input_id
      and workspace_id = new.workspace_id
      and status = 'open'
  ) then
    raise exception 'Ideas belong to an open post in the same workspace'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_post_idea_set() from public, anon, authenticated;

drop trigger if exists post_idea_sets_guard on public.post_idea_sets;
create trigger post_idea_sets_guard
  before insert or update on public.post_idea_sets
  for each row
  execute function private.guard_post_idea_set();

create or replace function private.guard_post_idea()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (
    new.workspace_id is distinct from old.workspace_id
    or new.post_input_id is distinct from old.post_input_id
    or new.set_id is distinct from old.set_id
    or new.position is distinct from old.position
  ) then
    raise exception 'An idea stays in the set it was pitched in'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.post_idea_sets
    where id = new.set_id
      and workspace_id = new.workspace_id
      and post_input_id = new.post_input_id
  ) then
    raise exception 'An idea belongs to a set in the same workspace'
      using errcode = '42501';
  end if;

  if tg_op = 'INSERT' and (
    select count(*)
    from public.post_ideas
    where set_id = new.set_id
  ) >= 5 then
    raise exception 'A set holds 5 ideas'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_post_idea() from public, anon, authenticated;

drop trigger if exists post_ideas_guard on public.post_ideas;
create trigger post_ideas_guard
  before insert or update on public.post_ideas
  for each row
  execute function private.guard_post_idea();

alter table public.post_idea_sets enable row level security;
alter table public.post_ideas enable row level security;

drop policy if exists post_idea_sets_select_member on public.post_idea_sets;
create policy post_idea_sets_select_member
  on public.post_idea_sets
  for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_idea_sets_insert_member on public.post_idea_sets;
create policy post_idea_sets_insert_member
  on public.post_idea_sets
  for insert
  to authenticated
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_idea_sets_delete_member on public.post_idea_sets;
create policy post_idea_sets_delete_member
  on public.post_idea_sets
  for delete
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_ideas_select_member on public.post_ideas;
create policy post_ideas_select_member
  on public.post_ideas
  for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_ideas_insert_member on public.post_ideas;
create policy post_ideas_insert_member
  on public.post_ideas
  for insert
  to authenticated
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_ideas_update_member on public.post_ideas;
create policy post_ideas_update_member
  on public.post_ideas
  for update
  to authenticated
  using ((select private.is_workspace_member(workspace_id)))
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists post_ideas_delete_member on public.post_ideas;
create policy post_ideas_delete_member
  on public.post_ideas
  for delete
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

revoke all on table public.post_idea_sets from public, anon, authenticated;
grant select, insert, delete on table public.post_idea_sets to authenticated;

revoke all on table public.post_ideas from public, anon, authenticated;
grant select, insert, update, delete on table public.post_ideas to authenticated;
