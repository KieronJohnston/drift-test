-- Drift account storage. Run this once in your Supabase project: SQL Editor -> New query -> paste -> Run.
-- Row Level Security makes sure each signed-in user can only see and change their own rows.

create table if not exists public.drift_state (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.drift_plays (
  id        bigint generated always as identity primary key,
  user_id   uuid not null references auth.users (id) on delete cascade,
  ts        timestamptz not null,
  track_id  text not null,
  ms_played integer not null,
  payload   jsonb not null,
  constraint drift_plays_unique unique (user_id, ts, track_id, ms_played)
);

create index if not exists drift_plays_user_ts on public.drift_plays (user_id, ts);

alter table public.drift_state enable row level security;
alter table public.drift_plays enable row level security;

-- drift_state policies
drop policy if exists "own state: select" on public.drift_state;
drop policy if exists "own state: insert" on public.drift_state;
drop policy if exists "own state: update" on public.drift_state;
drop policy if exists "own state: delete" on public.drift_state;
create policy "own state: select" on public.drift_state for select using (auth.uid() = user_id);
create policy "own state: insert" on public.drift_state for insert with check (auth.uid() = user_id);
create policy "own state: update" on public.drift_state for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own state: delete" on public.drift_state for delete using (auth.uid() = user_id);

-- drift_plays policies
drop policy if exists "own plays: select" on public.drift_plays;
drop policy if exists "own plays: insert" on public.drift_plays;
drop policy if exists "own plays: update" on public.drift_plays;
drop policy if exists "own plays: delete" on public.drift_plays;
create policy "own plays: select" on public.drift_plays for select using (auth.uid() = user_id);
create policy "own plays: insert" on public.drift_plays for insert with check (auth.uid() = user_id);
create policy "own plays: update" on public.drift_plays for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own plays: delete" on public.drift_plays for delete using (auth.uid() = user_id);
