-- Zhongwen Book 5 Studio — Supabase Multi-Device Sync Schema (RLS enabled)
-- Apply once in your Supabase project's SQL Editor before enabling VITE_SUPABASE_URL sync.

create table if not exists public.study_records (
  user_id uuid not null references auth.users(id) on delete cascade,
  lexeme_id text not null,
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, lexeme_id)
);

create table if not exists public.prereq_status (
  user_id uuid not null references auth.users(id) on delete cascade,
  char text not null,
  status text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, char)
);

create table if not exists public.review_logs (
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, client_id)
);

create table if not exists public.zaoju_entries (
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, client_id)
);

create table if not exists public.quiz_attempts (
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, client_id)
);

create table if not exists public.item_flags (
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, client_id)
);

create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.study_records enable row level security;
alter table public.prereq_status enable row level security;
alter table public.review_logs enable row level security;
alter table public.zaoju_entries enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.item_flags enable row level security;
alter table public.user_settings enable row level security;

create policy "own study_records" on public.study_records
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "own prereq_status" on public.prereq_status
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "own review_logs" on public.review_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "own zaoju_entries" on public.zaoju_entries
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "own quiz_attempts" on public.quiz_attempts
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "own item_flags" on public.item_flags
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "own user_settings" on public.user_settings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
