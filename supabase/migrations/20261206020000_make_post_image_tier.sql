-- App-wide choice for the picture Make the post generates.
-- best is the default. An app admin can switch it to standard.
-- Signed-in people can read it, because the brief's cost line uses that row's ceiling.
-- Only an app admin can change it. Running this again does not reset a choice and does not delete rows.

create table if not exists public.app_settings (
  key text primary key,
  value text not null,
  constraint app_settings_key_length check (char_length(key) between 1 and 80),
  constraint app_settings_value_length check (char_length(value) between 1 and 40),
  constraint app_settings_picture_tier_check check (
    key <> 'make_post_image_tier' or value in ('best', 'standard')
  )
);

comment on table public.app_settings is
  'One row per app-wide choice. make_post_image_tier is best or standard for the picture Make the post generates.';

insert into public.app_settings (key, value)
values ('make_post_image_tier', 'best')
on conflict (key) do nothing;

create or replace function private.guard_app_setting()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.key is distinct from old.key then
    raise exception 'An app setting keeps its key'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_app_setting() from public, anon, authenticated;

drop trigger if exists app_settings_guard on public.app_settings;
create trigger app_settings_guard
  before update on public.app_settings
  for each row
  execute function private.guard_app_setting();

alter table public.app_settings enable row level security;

drop policy if exists app_settings_select_authenticated on public.app_settings;
create policy app_settings_select_authenticated
  on public.app_settings
  for select
  to authenticated
  using (true);

drop policy if exists app_settings_update_admin on public.app_settings;
create policy app_settings_update_admin
  on public.app_settings
  for update
  to authenticated
  using ((select private.is_app_admin()))
  with check ((select private.is_app_admin()));

revoke all on table public.app_settings from public, anon, authenticated;
grant select, update on table public.app_settings to authenticated;
