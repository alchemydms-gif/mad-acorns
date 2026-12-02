create table public.notes (
  id uuid primary key default gen_random_uuid(),
  body text not null,
  created_at timestamptz not null default now(),
  constraint notes_body_length check (char_length(body) between 1 and 500)
);

alter table public.notes enable row level security;

create policy "anyone can read notes"
  on public.notes
  for select
  to anon, authenticated
  using (true);

create policy "anyone can insert notes"
  on public.notes
  for insert
  to anon, authenticated
  with check (char_length(body) between 1 and 500);

grant select, insert on table public.notes to anon, authenticated;
