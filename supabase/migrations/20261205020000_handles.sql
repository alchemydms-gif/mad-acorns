-- Handles are labels for a workspace's social accounts, for example @dave.grows
-- on Instagram. Nothing here is a platform login, token, or password.
-- The profile columns are the optional Handles screen: learned style, kept
-- posts, default tone chips, who it's for, words to avoid, and pasted examples.
-- Colors and a logo stay out for now. Example screenshots are files in a
-- private Storage bucket, linked from handle_example_screenshots. No image
-- bytes and no platform tokens are stored in Postgres.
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
    and pg_catalog.cardinality(words) <= 100
    and not exists (
      select 1
      from pg_catalog.unnest(words) as avoided
      where avoided is null
        or avoided <> pg_catalog.btrim(avoided)
        or pg_catalog.char_length(avoided) < 1
        or pg_catalog.char_length(avoided) > 40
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
  'Optional words and hashtags the prompt should not use. Each word is at most 40 characters. At most 100 words.';

comment on column public.handles.examples is
  'Optional pasted posts or links, one per line, used to learn the style summary.';

create index if not exists handles_workspace_created_idx
  on public.handles (workspace_id, created_at);

-- The same name on the same platform cannot be added twice in one workspace.
-- Comparison ignores capital letters, so @Dave.Grows and @dave.grows collide.
create unique index if not exists handles_workspace_platform_lower_name_idx
  on public.handles (workspace_id, platform, lower(name));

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

-- Private bucket for "Learn it from examples" screenshots.
-- Path shape: <workspace_id>/<handle_id>/<file>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'handle-example-screenshots',
  'handle-example-screenshots',
  false,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp']::text[]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function private.handle_example_workspace_id(object_name text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
declare
  workspace_text text;
begin
  if object_name is null then
    return null;
  end if;
  workspace_text := (storage.foldername(object_name))[1];
  if workspace_text is null
     or workspace_text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  return workspace_text::uuid;
end;
$$;

revoke all on function private.handle_example_workspace_id(text) from public, anon, authenticated, service_role;
grant execute on function private.handle_example_workspace_id(text) to authenticated, service_role;

-- The caller's handle policies apply, so another workspace's handle does not match.
create or replace function private.handle_example_object_matches_handle(object_name text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select case
    when object_name is null then false
    else
    pg_catalog.array_length(pg_catalog.string_to_array(object_name, '/'), 1) = 3
    and (storage.foldername(object_name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and (storage.foldername(object_name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and pg_catalog.split_part(object_name, '/', 3) ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$'
    and pg_catalog.strpos(pg_catalog.split_part(object_name, '/', 3), '..') = 0
    and exists (
      select 1
      from public.handles
      where id = ((storage.foldername(object_name))[2])::uuid
        and workspace_id = ((storage.foldername(object_name))[1])::uuid
    )
  end;
$$;

revoke all on function private.handle_example_object_matches_handle(text) from public, anon, authenticated, service_role;
grant execute on function private.handle_example_object_matches_handle(text) to authenticated, service_role;

drop policy if exists handle_example_screenshots_objects_select on storage.objects;
create policy handle_example_screenshots_objects_select
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'handle-example-screenshots'
    and (select private.is_workspace_member(private.handle_example_workspace_id(name)))
    and (select private.handle_example_object_matches_handle(name))
  );

drop policy if exists handle_example_screenshots_objects_insert on storage.objects;
create policy handle_example_screenshots_objects_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'handle-example-screenshots'
    and (select private.is_workspace_member(private.handle_example_workspace_id(name)))
    and (select private.handle_example_object_matches_handle(name))
  );

drop policy if exists handle_example_screenshots_objects_update on storage.objects;
create policy handle_example_screenshots_objects_update
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'handle-example-screenshots'
    and (select private.is_workspace_member(private.handle_example_workspace_id(name)))
    and (select private.handle_example_object_matches_handle(name))
  )
  with check (
    bucket_id = 'handle-example-screenshots'
    and (select private.is_workspace_member(private.handle_example_workspace_id(name)))
    and (select private.handle_example_object_matches_handle(name))
  );

drop policy if exists handle_example_screenshots_objects_delete on storage.objects;
create policy handle_example_screenshots_objects_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'handle-example-screenshots'
    and (select private.is_workspace_member(private.handle_example_workspace_id(name)))
    and (select private.handle_example_object_matches_handle(name))
  );

create table if not exists public.handle_example_screenshots (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  handle_id uuid not null references public.handles (id) on delete cascade,
  path text not null,
  size_bytes integer not null,
  content_type text not null,
  created_at timestamptz not null default now(),
  constraint handle_example_screenshots_path_key unique (path),
  constraint handle_example_screenshots_path_check check (
    path = workspace_id::text || '/' || handle_id::text || '/' || split_part(path, '/', 3)
    and split_part(path, '/', 4) = ''
    and split_part(path, '/', 3) ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$'
    and strpos(split_part(path, '/', 3), '..') = 0
  ),
  constraint handle_example_screenshots_size_check check (
    size_bytes between 1 and 5242880
  ),
  constraint handle_example_screenshots_content_type_check check (
    content_type in ('image/png', 'image/jpeg', 'image/webp')
  )
);

comment on table public.handle_example_screenshots is
  'Links a handle to one screenshot in the private handle-example-screenshots bucket. Image bytes are not stored here.';

comment on column public.handle_example_screenshots.path is
  'Object path inside the private bucket: workspace id, handle id, then the file name.';

comment on column public.handle_example_screenshots.size_bytes is
  'File size in bytes. At most 5 MB, matching the bucket limit.';

create index if not exists handle_example_screenshots_handle_idx
  on public.handle_example_screenshots (handle_id, created_at);

create or replace function private.reject_screenshot_handle_mismatch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.handles
    where id = new.handle_id
      and workspace_id = new.workspace_id
  ) then
    raise exception 'A screenshot belongs to a handle in the same workspace'
      using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (
    new.workspace_id is distinct from old.workspace_id
    or new.handle_id is distinct from old.handle_id
    or new.path is distinct from old.path
  ) then
    raise exception 'A screenshot link cannot be moved'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.reject_screenshot_handle_mismatch() from public, anon, authenticated;

drop trigger if exists handle_example_screenshots_match_handle on public.handle_example_screenshots;
create trigger handle_example_screenshots_match_handle
  before insert or update on public.handle_example_screenshots
  for each row
  execute function private.reject_screenshot_handle_mismatch();

alter table public.handle_example_screenshots enable row level security;

drop policy if exists handle_example_screenshots_select_member on public.handle_example_screenshots;
create policy handle_example_screenshots_select_member
  on public.handle_example_screenshots
  for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists handle_example_screenshots_insert_member on public.handle_example_screenshots;
create policy handle_example_screenshots_insert_member
  on public.handle_example_screenshots
  for insert
  to authenticated
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists handle_example_screenshots_delete_member on public.handle_example_screenshots;
create policy handle_example_screenshots_delete_member
  on public.handle_example_screenshots
  for delete
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

revoke all on table public.handle_example_screenshots from public, anon, authenticated;
grant select, insert, delete on table public.handle_example_screenshots to authenticated;
