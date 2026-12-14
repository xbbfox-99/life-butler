-- ============================================================
-- 生活管家 LifeButler — Supabase PostgreSQL Schema
-- 請複製此檔案內容貼到 Supabase Dashboard -> SQL Editor 執行
-- ============================================================

-- 1. 行事曆事件 (Calendar Events)
create table if not exists public.calendar_events (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  event_date date not null,
  start_time text,
  location text,
  category text not null default '個人',
  notes text,
  completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_calendar_events_user_date
  on public.calendar_events (user_id, event_date desc);

-- 2. 日常記錄 (Daily Life Logs: 機車保養、維修、消費、生活記事)
create table if not exists public.daily_logs (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  log_date date not null,
  category text not null default '生活備忘',
  cost numeric(10, 2),
  mileage integer,
  next_due_date date,
  tags text[] not null default '{}',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_daily_logs_user_date
  on public.daily_logs (user_id, log_date desc);

-- 3. 健身記錄 (Fitness Workouts)
create table if not exists public.fitness_logs (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  workout_date date not null,
  title text not null,
  focus_area text not null default '胸',
  sub_focus text,
  duration_min integer not null default 45,
  body_weight_kg numeric(5, 2),
  exercises jsonb not null default '[]'::jsonb,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_fitness_logs_user_date
  on public.fitness_logs (user_id, workout_date desc);

-- ============================================================
-- Row Level Security (RLS)：確保只有本人能讀寫自己的資料
-- ============================================================
alter table public.calendar_events enable row level security;
alter table public.daily_logs enable row level security;
alter table public.fitness_logs enable row level security;

-- Calendar Events policies
drop policy if exists "Users manage own calendar events" on public.calendar_events;
create policy "Users manage own calendar events"
  on public.calendar_events
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Daily Logs policies
drop policy if exists "Users manage own daily logs" on public.daily_logs;
create policy "Users manage own daily logs"
  on public.daily_logs
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Fitness Logs policies
drop policy if exists "Users manage own fitness logs" on public.fitness_logs;
create policy "Users manage own fitness logs"
  on public.fitness_logs
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
