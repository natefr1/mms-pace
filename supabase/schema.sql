-- MMS Pace backend: accounts (username + password), friends, shared tracks + runs, chat.
-- Applied automatically by Claude through the Supabase connector; kept here for reference.

-- ---------- profiles (one per account) ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (username ~ '^[a-z0-9_.]{3,24}$'),
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy profiles_read on public.profiles for select to authenticated using (true);
create policy profiles_update_own on public.profiles for update to authenticated using (id = (select auth.uid()));

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, username) values (new.id, lower(new.raw_user_meta_data ->> 'username'));
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create or replace function public.username_taken(u text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where username = lower(u));
$$;
grant execute on function public.username_taken(text) to anon, authenticated;

-- ---------- friends ----------
create table if not exists public.friendships (
  id bigint generated always as identity primary key,
  requester uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  addressee uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  unique (requester, addressee),
  check (requester <> addressee)
);
create index if not exists friendships_addressee on public.friendships(addressee);
alter table public.friendships enable row level security;
create policy friends_read on public.friendships for select to authenticated
  using ((select auth.uid()) in (requester, addressee));
create policy friends_request on public.friendships for insert to authenticated
  with check (requester = (select auth.uid()) and status = 'pending');
create policy friends_accept on public.friendships for update to authenticated
  using (addressee = (select auth.uid())) with check (addressee = (select auth.uid()));
create policy friends_remove on public.friendships for delete to authenticated
  using ((select auth.uid()) in (requester, addressee));

create or replace function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select a = b or exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester = a and f.addressee = b) or (f.requester = b and f.addressee = a))
  );
$$;
grant execute on function public.are_friends(uuid, uuid) to authenticated;

-- ---------- shared tracks + leaderboard runs ----------
create table if not exists public.tracks (
  id text primary key,
  owner uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name text not null,
  meters double precision not null default 0,
  pts jsonb not null,
  lap boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists tracks_owner on public.tracks(owner);
alter table public.tracks enable row level security;
create policy tracks_read on public.tracks for select to authenticated using (public.are_friends(owner, (select auth.uid())));
create policy tracks_insert on public.tracks for insert to authenticated with check (owner = (select auth.uid()));
create policy tracks_update on public.tracks for update to authenticated using (owner = (select auth.uid()));
create policy tracks_delete on public.tracks for delete to authenticated using (owner = (select auth.uid()));

create table if not exists public.runs (
  id text primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  track_id text not null references public.tracks(id) on delete cascade,
  driver text not null,
  seconds double precision not null,
  meters double precision not null default 0,
  top_speed double precision not null default 0,
  avg_speed double precision not null default 0,
  car text default '',
  splits jsonb,
  created_at timestamptz not null default now()
);
create index if not exists runs_track on public.runs(track_id);
create index if not exists runs_user on public.runs(user_id);
alter table public.runs enable row level security;
create policy runs_read on public.runs for select to authenticated using (
  exists (select 1 from public.tracks t where t.id = track_id and public.are_friends(t.owner, (select auth.uid())))
);
create policy runs_insert on public.runs for insert to authenticated with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.tracks t where t.id = track_id and public.are_friends(t.owner, (select auth.uid())))
);
create policy runs_update on public.runs for update to authenticated using (user_id = (select auth.uid()));
create policy runs_delete on public.runs for delete to authenticated using (user_id = (select auth.uid()));

-- ---------- chat ----------
create table if not exists public.messages (
  id bigint generated always as identity primary key,
  sender uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  recipient uuid not null references public.profiles(id) on delete cascade,
  body text not null default '',
  kind text not null default 'text' check (kind in ('text', 'track', 'trip', 'clip')),
  payload jsonb,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists messages_pair on public.messages(sender, recipient, created_at);
create index if not exists messages_recipient on public.messages(recipient, created_at);
alter table public.messages enable row level security;
create policy messages_read on public.messages for select to authenticated using ((select auth.uid()) in (sender, recipient));
create policy messages_send on public.messages for insert to authenticated
  with check (sender = (select auth.uid()) and public.are_friends(sender, recipient));
create policy messages_mark_read on public.messages for update to authenticated using (recipient = (select auth.uid()));

alter publication supabase_realtime add table public.messages;
