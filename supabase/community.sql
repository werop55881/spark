-- Opt-in community feedback (run after schema.sql if you want shared signals).
-- Only idea text, rating and flavor are stored - never prompts or topics.

create table if not exists public.idea_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  flavor text not null default 'any',
  rating text not null check (rating in ('like', 'dislike')),
  idea jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.idea_feedback enable row level security;

-- Signed-in users can contribute their own ratings...
create policy "insert own ratings" on public.idea_feedback
  for insert with check (auth.uid() = user_id);

-- ...and read the aggregate signal.
create policy "read community ratings" on public.idea_feedback
  for select using (auth.role() = 'authenticated');

grant select, insert on public.idea_feedback to authenticated;
