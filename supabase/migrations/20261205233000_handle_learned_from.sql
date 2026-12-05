-- Learn from these records when a handle's style was last learned, and a
-- fingerprint of the examples and screenshots that learn read.
-- The Handles screen compares the fingerprint with the current examples so
-- it can say they changed. Empty last_learned_at means it has not learned yet.
-- Does not delete rows. Safe to run more than once.
--
-- Row access stays on the existing handles policies, which use
-- private.is_workspace_member. The workspace-change trigger does not look
-- at these columns.

alter table public.handles
  add column if not exists last_learned_at timestamptz;

alter table public.handles
  add column if not exists learned_from text;

update public.handles
set learned_from = ''
where learned_from is null;

alter table public.handles
  alter column learned_from set default '';

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'handles'
      and column_name = 'learned_from'
      and is_nullable = 'YES'
  ) then
    alter table public.handles
      alter column learned_from set not null;
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conname = 'handles_learned_from_length'
      and conrelid = 'public.handles'::regclass
  ) then
    alter table public.handles
      add constraint handles_learned_from_length
      check (char_length(learned_from) <= 40000);
  end if;
end
$$;

comment on column public.handles.last_learned_at is
  'When Learn from these last saved the style summary. Empty means examples have not been learned yet.';

comment on column public.handles.learned_from is
  'Fingerprint of the examples text and screenshot ids from the last learn. The Handles screen compares it with the current examples.';
