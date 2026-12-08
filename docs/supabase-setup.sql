-- =============================================================================
-- FinTrack — Supabase PostgreSQL Schema, Row Level Security & Private Storage
-- =============================================================================
-- Run this entire script in your Supabase Dashboard -> SQL Editor.
-- Safe to re-run: wrapped in a single transaction, and all tables, indexes,
-- triggers, policies, permissions, and bucket settings are applied idempotently.
-- =============================================================================

begin;

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. Shared trigger helper for updated_at timestamps
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Profiles table (1:1 with auth.users)
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default ''
    check (char_length(full_name) <= 120),
  currency text not null default 'INR'
    check (currency in ('INR', 'USD', 'EUR', 'GBP', 'AED', 'JPY', 'CAD', 'AUD', 'SGD')),
  theme text not null default 'light'
    check (theme in ('light', 'dark', 'system')),
  opening_balance numeric(14, 2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists set_profiles_updated_at on public.profiles;
create trigger set_profiles_updated_at
  before update on public.profiles
  for each row
  execute function public.set_updated_at();

-- Automatically create a profile row whenever a new Supabase Auth user registers
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (
    new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), ''), 120)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Prevent direct RPC execution of the security definer trigger function
revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- -----------------------------------------------------------------------------
-- 3. Statement imports table (tracks private Storage uploads & import runs)
-- -----------------------------------------------------------------------------
create table if not exists public.statement_imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  file_name text not null
    check (char_length(trim(file_name)) between 1 and 255),
  storage_path text not null
    check (char_length(trim(storage_path)) between 1 and 512),
  file_size_bytes bigint not null
    check (file_size_bytes > 0 and file_size_bytes <= 10485760),
  mime_type text not null default ''
    check (char_length(mime_type) <= 120),
  row_count integer not null default 0 check (row_count >= 0),
  imported_count integer not null default 0 check (imported_count >= 0),
  skipped_count integer not null default 0 check (skipped_count >= 0),
  status text not null default 'uploaded'
    check (status in ('uploaded', 'completed', 'failed')),
  created_at timestamptz not null default now()
);

create index if not exists idx_statement_imports_user_created
  on public.statement_imports (user_id, created_at desc);

-- -----------------------------------------------------------------------------
-- 4. Transactions table
-- -----------------------------------------------------------------------------
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  description text not null
    check (char_length(trim(description)) between 2 and 80),
  amount numeric(14, 2) not null
    check (amount > 0 and amount <= 1000000000),
  currency text not null default 'INR'
    check (currency in ('INR', 'USD', 'EUR', 'GBP', 'AED', 'JPY', 'CAD', 'AUD', 'SGD')),
  type text not null check (type in ('income', 'expense')),
  category text not null
    check (char_length(trim(category)) between 1 and 60),
  date date not null,
  payment_method text not null
    check (char_length(trim(payment_method)) between 1 and 60),
  status text not null default 'Completed'
    check (status in ('Completed', 'Pending')),
  notes text not null default '' check (char_length(notes) <= 300),
  import_id uuid references public.statement_imports (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_transactions_user_date
  on public.transactions (user_id, date desc, created_at desc);

create index if not exists idx_transactions_user_type_category
  on public.transactions (user_id, type, category);

create index if not exists idx_transactions_import_id
  on public.transactions (import_id)
  where import_id is not null;

drop trigger if exists set_transactions_updated_at on public.transactions;
create trigger set_transactions_updated_at
  before update on public.transactions
  for each row
  execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. Budgets table (monthly limit per category per user)
-- -----------------------------------------------------------------------------
create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  category text not null
    check (char_length(trim(category)) between 1 and 60),
  monthly_limit numeric(14, 2) not null check (monthly_limit > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint budgets_user_category_unique unique (user_id, category)
);

create index if not exists idx_budgets_user
  on public.budgets (user_id);

drop trigger if exists set_budgets_updated_at on public.budgets;
create trigger set_budgets_updated_at
  before update on public.budgets
  for each row
  execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. Savings goals table
-- -----------------------------------------------------------------------------
create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null
    check (char_length(trim(name)) between 2 and 60),
  target_amount numeric(14, 2) not null check (target_amount > 0),
  current_amount numeric(14, 2) not null default 0 check (current_amount >= 0),
  target_date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_goals_user_target_date
  on public.goals (user_id, target_date asc);

drop trigger if exists set_goals_updated_at on public.goals;
create trigger set_goals_updated_at
  before update on public.goals
  for each row
  execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 7. Row Level Security (RLS) policies — strict per-user isolation
-- -----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.statement_imports enable row level security;
alter table public.transactions enable row level security;
alter table public.budgets enable row level security;
alter table public.goals enable row level security;

-- Profiles (no client DELETE policy; deletion cascades only from auth.users)
drop policy if exists "profiles_delete_own" on public.profiles;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Statement imports (enforces user-owned `{uid}/...` storage_path prefix)
drop policy if exists "statement_imports_select_own" on public.statement_imports;
create policy "statement_imports_select_own"
  on public.statement_imports for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "statement_imports_insert_own" on public.statement_imports;
create policy "statement_imports_insert_own"
  on public.statement_imports for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and storage_path like ((select auth.uid())::text || '/%')
    and position('..' in storage_path) = 0
  );

drop policy if exists "statement_imports_update_own" on public.statement_imports;
create policy "statement_imports_update_own"
  on public.statement_imports for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and storage_path like ((select auth.uid())::text || '/%')
    and position('..' in storage_path) = 0
  );

drop policy if exists "statement_imports_delete_own" on public.statement_imports;
create policy "statement_imports_delete_own"
  on public.statement_imports for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Transactions (also verifies optional import_id belongs to the same user)
drop policy if exists "transactions_select_own" on public.transactions;
create policy "transactions_select_own"
  on public.transactions for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "transactions_insert_own" on public.transactions;
create policy "transactions_insert_own"
  on public.transactions for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and (
      import_id is null
      or exists (
        select 1
        from public.statement_imports si
        where si.id = import_id
          and si.user_id = (select auth.uid())
      )
    )
  );

drop policy if exists "transactions_update_own" on public.transactions;
create policy "transactions_update_own"
  on public.transactions for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and (
      import_id is null
      or exists (
        select 1
        from public.statement_imports si
        where si.id = import_id
          and si.user_id = (select auth.uid())
      )
    )
  );

drop policy if exists "transactions_delete_own" on public.transactions;
create policy "transactions_delete_own"
  on public.transactions for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Budgets
drop policy if exists "budgets_select_own" on public.budgets;
create policy "budgets_select_own"
  on public.budgets for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "budgets_insert_own" on public.budgets;
create policy "budgets_insert_own"
  on public.budgets for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "budgets_update_own" on public.budgets;
create policy "budgets_update_own"
  on public.budgets for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "budgets_delete_own" on public.budgets;
create policy "budgets_delete_own"
  on public.budgets for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Goals
drop policy if exists "goals_select_own" on public.goals;
create policy "goals_select_own"
  on public.goals for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "goals_insert_own" on public.goals;
create policy "goals_insert_own"
  on public.goals for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "goals_update_own" on public.goals;
create policy "goals_update_own"
  on public.goals for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "goals_delete_own" on public.goals;
create policy "goals_delete_own"
  on public.goals for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- -----------------------------------------------------------------------------
-- 8. Private Supabase Storage bucket for uploaded bank statements
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'statements',
  'statements',
  false,
  10485760,
  array[
    'text/csv',
    'application/csv',
    'text/plain',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]
)
on conflict (id) do update
set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Storage RLS policies: users may only access files inside their own `{user_id}/` folder,
-- and uploads/updates are restricted to .csv, .xlsx, and .xls file extensions
drop policy if exists "statements_select_own" on storage.objects;
create policy "statements_select_own"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'statements'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "statements_insert_own" on storage.objects;
create policy "statements_insert_own"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'statements'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and lower(storage.extension(name)) in ('csv', 'xlsx', 'xls')
  );

drop policy if exists "statements_update_own" on storage.objects;
create policy "statements_update_own"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'statements'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'statements'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and lower(storage.extension(name)) in ('csv', 'xlsx', 'xls')
  );

drop policy if exists "statements_delete_own" on storage.objects;
create policy "statements_delete_own"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'statements'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

commit;
