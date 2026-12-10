-- Google Calendar sync (Allow / Don't allow pop-up). Run once, after schema.sql.
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create table if not exists public.calendar_prefs (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  choice text not null check (choice in ('allow','deny')),
  updated_at timestamptz not null default now()
);
alter table public.calendar_prefs enable row level security;
create policy "own pref read" on public.calendar_prefs for select using (user_id = auth.uid());
create policy "own pref add" on public.calendar_prefs for insert with check (user_id = auth.uid());
create policy "own pref edit" on public.calendar_prefs for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Server-only tables (no policies: only the server functions can read them)
create table if not exists public.google_links (user_id uuid primary key references auth.users(id) on delete cascade, refresh_token text not null, calendar_id text, google_email text, status text not null default 'ok', connected_at timestamptz not null default now());
alter table public.google_links enable row level security;
create table if not exists public.google_events (user_id uuid not null references auth.users(id) on delete cascade, task_id text not null, event_id text not null, key text, primary key (user_id, task_id));
alter table public.google_events enable row level security;
create table if not exists public.oauth_states (state text primary key, user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now());
alter table public.oauth_states enable row level security;
create table if not exists public.sync_state (id int primary key default 1 check (id = 1), locked_until timestamptz, dirty boolean not null default false);
alter table public.sync_state enable row level security;
insert into public.sync_state (id) values (1) on conflict do nothing;

-- my_calendar(), claim_sync(), finish_sync(), release_sync(), check_sync_secret(),
-- queue_calendar_sync() trigger on tasks/equipment, vault secret 'calendar_sync_secret'
-- and the hourly cron job 'calendar-sync-hourly' are defined in the
-- "google_calendar_sync" migration applied to the Supabase project.
