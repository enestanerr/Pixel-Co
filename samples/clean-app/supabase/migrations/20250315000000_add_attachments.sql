create table public.attachments (
  id bigint generated always as identity primary key,
  note_id bigint not null references public.notes (id) on delete cascade,
  owner_id uuid not null references public.users (id) on delete cascade,
  filename text not null,
  path text not null,
  created_at timestamptz not null default now()
);

alter table public.attachments enable row level security;

create policy "owners manage their attachments" on public.attachments
  for all using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
