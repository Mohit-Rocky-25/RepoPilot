-- Optional Supabase Schema for RepoPilot
-- Note: RepoPilot uses Supabase primarily for Google OAuth (auth.users).
-- All workspace drafts, bookmarks, and repo indices work 100% locally in
-- browser IndexedDB/localStorage if Supabase is unconfigured.

create table if not exists public.user_workspaces (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  repo_full_name text not null,
  commit_sha text not null,
  title text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.user_workspaces enable row level security;

create policy "Users can view their own workspaces"
  on public.user_workspaces
  for select
  using (auth.uid() = user_id);

create policy "Users can insert their own workspaces"
  on public.user_workspaces
  for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own workspaces"
  on public.user_workspaces
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete their own workspaces"
  on public.user_workspaces
  for delete
  using (auth.uid() = user_id);
