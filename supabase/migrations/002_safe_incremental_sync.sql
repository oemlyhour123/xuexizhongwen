-- Zhongwen Book 5 Studio — Safe Incremental Multi-Device Sync Migration
-- Adds updated_at tracking on mutable tables, indexes for deterministic pagination,
-- and LWW trigger guards so older stale clients cannot regress newer server rows.

alter table public.zaoju_entries
  add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_study_records_user_updated
  on public.study_records (user_id, updated_at desc, lexeme_id);

create index if not exists idx_prereq_status_user_updated
  on public.prereq_status (user_id, updated_at desc, char);

create index if not exists idx_review_logs_user_created
  on public.review_logs (user_id, created_at asc, client_id);

create index if not exists idx_zaoju_entries_user_updated
  on public.zaoju_entries (user_id, updated_at desc, client_id);

create index if not exists idx_quiz_attempts_user_created
  on public.quiz_attempts (user_id, created_at asc, client_id);

create index if not exists idx_item_flags_user_created
  on public.item_flags (user_id, created_at asc, client_id);

-- Guard function: on UPDATE, reject regression if incoming updated_at is older than stored updated_at
create or replace function public.preserve_newer_updated_at()
returns trigger
language plpgsql
as $$
begin
  if old.updated_at is not null and new.updated_at is not null and new.updated_at < old.updated_at then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_study_records_lww on public.study_records;
create trigger trg_study_records_lww
  before update on public.study_records
  for each row execute function public.preserve_newer_updated_at();

drop trigger if exists trg_prereq_status_lww on public.prereq_status;
create trigger trg_prereq_status_lww
  before update on public.prereq_status
  for each row execute function public.preserve_newer_updated_at();

drop trigger if exists trg_zaoju_entries_lww on public.zaoju_entries;
create trigger trg_zaoju_entries_lww
  before update on public.zaoju_entries
  for each row execute function public.preserve_newer_updated_at();

drop trigger if exists trg_user_settings_lww on public.user_settings;
create trigger trg_user_settings_lww
  before update on public.user_settings
  for each row execute function public.preserve_newer_updated_at();
