-- Handles are labels for a workspace's social accounts, for example @dave.grows
-- on Instagram. Nothing here is a platform login, token, or password.
-- The profile columns are the optional Handles screen: learned style, kept
-- posts, default tone chips, who it's for, words to avoid, and pasted examples.
-- Colors and a logo are drawn under "Look" but are not stored in the prototype,
-- so they are not columns yet.
-- Safe to run more than once.

create or replace function private.handle_default_tones_ok(tones text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select tones is not null
    and tones <@ array[
      'Funny',
      'Irreverent',
      'Sarcastic',
      'Informative',
      'Heartfelt',
      'Inspiring',
      'Nostalgic',
      'Calm',
      'Excited',
      'Matter-of-fact'
    ]::text[]
    and pg_catalog.cardinality(tones) = (
      select count(distinct tone)::integer
      from pg_catalog.unnest(tones) as tone
    );
$$;

create or replace function private.handle_words_to_avoid_ok(words text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select words is not null
    and pg_catalog.cardinality(words) <= 40
    and not exists (
      select 1
      from pg_catalog.unnest(words) as avoided
      where avoided is null
        or avoided <> pg_catalog.btrim(avoided)
        or pg_catalog.char_length(avoided) < 1
        or pg_catalog.char_length(avoided) > 80
        or pg_catalog.strpos(avoided, pg_catalog.chr(10)) > 0
        or pg_catalog.strpos(avoided, pg_catalog.chr(13)) > 0
    );
$$;

revoke all on function private.handle_default_tones_ok(text[]) from public, anon, authenticated, service_role;
revoke all on function private.handle_words_to_avoid_ok(text[]) from public, anon, authenticated, service_role;
grant execute on function private.handle_default_tones_ok(text[]) to authenticated, service_role;
grant execute on function private.handle_words_to_avoid_ok(text[]) to authenticated, service_role;

create table if not exists public.handles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  platform text not null,
  name text not null,
  learned_summary text not null default '',
  kept_post_count integer not null default 0,
  default_tones text[] not null default '{}',
  audience text not null default '',
  words_to_avoid text[] not null default '{}',
  examples text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint handles_platform_check check (
    platform in (
      'Instagram',
      'Threads',
      'Facebook',
      'TikTok',
      'X',
      'Pinterest',
      'Bluesky',
      'YouTube Shorts',
      'LinkedIn'
    )
  ),
  constraint handles_name_length check (
    name = btrim(name)
    and char_length(name) between 1 and 80
    and strpos(name, chr(10)) = 0
    and strpos(name, chr(13)) = 0
  ),
  constraint handles_learned_summary_length check (
    learned_summary = btrim(learned_summary)
    and char_length(learned_summary) <= 2000
  ),
  constraint handles_kept_post_count_nonnegative check (kept_post_count >= 0),
  constraint handles_default_tones_check check (private.handle_default_tones_ok(default_tones)),
  constraint handles_audience_length check (
    audience = btrim(audience)
    and char_length(audience) <= 200
    and strpos(audience, chr(10)) = 0
    and strpos(audience, chr(13)) = 0
  ),
  constraint handles_words_to_avoid_check check (private.handle_words_to_avoid_ok(words_to_avoid)),
  constraint handles_examples_length check (
    examples = btrim(examples)
    and char_length(examples) <= 10000
  )
);

comment on table public.handles is
  'A social account label inside one workspace. No platform credentials. Profile fields are optional.';

comment on column public.handles.platform is
  'Platform chosen on the Handles screen: Instagram, Threads, Facebook, TikTok, X, Pinterest, Bluesky, YouTube Shorts, or LinkedIn.';

comment on column public.handles.name is
  'Handle or page name, for example @dave.grows or Dave (personal page).';

comment on column public.handles.learned_summary is
  'Plain style summary the person can edit. Empty until posts are kept or examples are learned.';

comment on column public.handles.kept_post_count is
  'How many approved posts have taught this handle. The Handles screen shows this count.';

comment on column public.handles.default_tones is
  'Optional default tone chips. Pre-selected on a new post and marked Default. Empty means no default.';

comment on column public.handles.audience is
  'Optional "Who it''s for". Empty when not set.';

comment on column public.handles.words_to_avoid is
  'Optional words and hashtags the prompt should not use.';

comment on column public.handles.examples is
  'Optional pasted posts or links, one per line, used to learn the style summary.';

create index if not exists handles_workspace_created_idx
  on public.handles (workspace_id, created_at);

create or replace function private.set_handle_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

revoke all on function private.set_handle_updated_at() from public, anon, authenticated;

create or replace function private.reject_handle_workspace_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.workspace_id is distinct from old.workspace_id then
    raise exception 'A handle stays in the workspace it was added to'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.reject_handle_workspace_change() from public, anon, authenticated;

drop trigger if exists handles_set_updated_at on public.handles;
create trigger handles_set_updated_at
  before update on public.handles
  for each row
  execute function private.set_handle_updated_at();

drop trigger if exists handles_reject_workspace_change on public.handles;
create trigger handles_reject_workspace_change
  before update on public.handles
  for each row
  execute function private.reject_handle_workspace_change();

alter table public.handles enable row level security;

drop policy if exists handles_select_member on public.handles;
create policy handles_select_member
  on public.handles
  for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists handles_insert_member on public.handles;
create policy handles_insert_member
  on public.handles
  for insert
  to authenticated
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists handles_update_member on public.handles;
create policy handles_update_member
  on public.handles
  for update
  to authenticated
  using ((select private.is_workspace_member(workspace_id)))
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists handles_delete_member on public.handles;
create policy handles_delete_member
  on public.handles
  for delete
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

revoke all on table public.handles from public, anon, authenticated;
grant select, insert, update, delete on table public.handles to authenticated;
