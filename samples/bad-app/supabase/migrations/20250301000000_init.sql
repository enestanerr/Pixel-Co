create table public.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table public.notes (
  id bigint generated always as identity primary key,
  owner_id uuid not null references public.users (id) on delete cascade,
  title text not null,
  body text not null default '',
  summary text,
  created_at timestamptz not null default now()
);

alter table public.users enable row level security;
alter table public.notes enable row level security;

create policy "users read themselves" on public.users
  for select using ((select auth.uid()) = id);

create policy "owners manage their notes" on public.notes
  for all using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
