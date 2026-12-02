-- MMS Pace crew server. Paste into Supabase → SQL Editor → Run. One time.
create table if not exists public.tracks (
  id text primary key,
  crew text not null,
  name text not null,
  owner text default '',
  meters double precision default 0,
  pts jsonb not null,
  created_at timestamptz default now()
);
create table if not exists public.runs (
  id text primary key,
  crew text not null,
  track_id text not null references public.tracks(id) on delete cascade,
  driver text not null,
  seconds double precision not null,
  meters double precision default 0,
  top_speed double precision default 0,
  avg_speed double precision default 0,
  car text default '',
  created_at timestamptz default now()
);
create index if not exists tracks_crew on public.tracks(crew);
create index if not exists runs_crew on public.runs(crew);

-- Just you and your friend: the app always filters by crew code, the anon key can read/write.
alter table public.tracks enable row level security;
alter table public.runs enable row level security;
drop policy if exists crew_all_tracks on public.tracks;
drop policy if exists crew_all_runs on public.runs;
create policy crew_all_tracks on public.tracks for all to anon using (true) with check (true);
create policy crew_all_runs on public.runs for all to anon using (true) with check (true);
