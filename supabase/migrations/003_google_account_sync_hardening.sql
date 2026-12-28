-- Zhongwen Studio — Google Account & Sync Hardening Migration (Additive)
-- Pins search_path on preserve_newer_updated_at(), aligns zaoju_entries pagination index
-- with fetchAllPaginated (user_id, created_at asc, client_id), and applies least-privilege
-- Data API grants alongside owner-scoped RLS (client sync only selects and upserts rows).

create or replace function public.preserve_newer_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.updated_at is not null and new.updated_at is not null and new.updated_at < old.updated_at then
    return old;
  end if;
  return new;
end;
$$;

create index if not exists idx_zaoju_entries_user_created
  on public.zaoju_entries (user_id, created_at asc, client_id);

-- Least-privilege Data API grants: owner-scoped RLS remains enforced for authenticated users;
-- anon has no access, and DELETE/TRUNCATE/REFERENCES/TRIGGER stay ungranted because client sync
-- only selects and upserts rows.
revoke all on table public.study_records from anon;
revoke delete, truncate, references, trigger on table public.study_records from authenticated;
grant select, insert, update on table public.study_records to authenticated;

revoke all on table public.prereq_status from anon;
revoke delete, truncate, references, trigger on table public.prereq_status from authenticated;
grant select, insert, update on table public.prereq_status to authenticated;

revoke all on table public.review_logs from anon;
revoke delete, truncate, references, trigger on table public.review_logs from authenticated;
grant select, insert, update on table public.review_logs to authenticated;

revoke all on table public.zaoju_entries from anon;
revoke delete, truncate, references, trigger on table public.zaoju_entries from authenticated;
grant select, insert, update on table public.zaoju_entries to authenticated;

revoke all on table public.quiz_attempts from anon;
revoke delete, truncate, references, trigger on table public.quiz_attempts from authenticated;
grant select, insert, update on table public.quiz_attempts to authenticated;

revoke all on table public.item_flags from anon;
revoke delete, truncate, references, trigger on table public.item_flags from authenticated;
grant select, insert, update on table public.item_flags to authenticated;

revoke all on table public.user_settings from anon;
revoke delete, truncate, references, trigger on table public.user_settings from authenticated;
grant select, insert, update on table public.user_settings to authenticated;
