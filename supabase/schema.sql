-- Spark cloud sync schema.
-- Run this once in your Supabase project: SQL Editor -> New query -> paste -> Run.

create table if not exists public.chats (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data jsonb,
  updated_at bigint not null,
  deleted boolean not null default false
);

create table if not exists public.board_items (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data jsonb,
  updated_at bigint not null,
  deleted boolean not null default false
);

-- Each user can only see and change their own rows.
alter table public.chats enable row level security;
alter table public.board_items enable row level security;

create policy "own chats" on public.chats
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "own board items" on public.board_items
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- API access for signed-in users. RLS above still limits rows to their owner;
-- anonymous requests stay denied.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.chats to authenticated;
grant select, insert, update, delete on public.board_items to authenticated;
