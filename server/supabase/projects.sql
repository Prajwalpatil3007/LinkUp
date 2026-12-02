-- Run this in the Supabase SQL editor. Keep RLS enabled; the backend accesses
-- this table with the service role key, which must never be sent to the client.
create table if not exists public.projects (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.projects enable row level security;
