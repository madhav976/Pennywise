begin;

-- Limit the API roles to row-level operations, including on older projects.
revoke all on table public.profiles, public.accounts, public.transactions,
  public.receipts, public.receipt_items, public.savings_goals, public.goal_contributions,
  public.recurring_contributions, public.account_transfers, public.recurring_schedules,
  public.recurring_payment_occurrences, public.expense_categories
from public, anon, authenticated;
grant select, insert, update, delete on table public.profiles, public.accounts, public.transactions,
  public.receipts, public.receipt_items, public.savings_goals, public.goal_contributions,
  public.recurring_contributions, public.account_transfers, public.recurring_schedules,
  public.recurring_payment_occurrences, public.expense_categories to authenticated;
grant select on table public.expense_categories to anon;

create policy own_payment_transaction on public.recurring_payment_occurrences
as restrictive for all to authenticated using (user_id = auth.uid())
with check (transaction_id is null or exists (
  select 1 from public.transactions t
  where t.id = recurring_payment_occurrences.transaction_id and t.user_id = auth.uid()
));
create policy own_recurring_rule on public.goal_contributions
as restrictive for all to authenticated using (user_id = auth.uid())
with check (recurring_rule_id is null or exists (
  select 1 from public.recurring_contributions r
  where r.id = goal_contributions.recurring_rule_id and r.user_id = auth.uid()
));

-- Only the server may consume a bucket. Store keyed digests, never raw addresses.
create table public.auth_attempts (
  digest text primary key,
  started timestamptz not null default now(),
  attempts integer not null default 1
);
alter table public.auth_attempts enable row level security;
revoke all on public.auth_attempts from public, anon, authenticated;
create index auth_attempt_expiry on public.auth_attempts(started);
create function public.consume_auth_attempt(bucket text, maximum integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare count_now integer;
begin
  delete from public.auth_attempts where started < now() - interval '1 day';
  insert into public.auth_attempts as a(digest) values(bucket)
  on conflict(digest) do update set
    attempts = case when a.started <= now()-interval '15 minutes' then 1 else a.attempts+1 end,
    started = case when a.started <= now()-interval '15 minutes' then now() else a.started end
  returning attempts into count_now;
  return count_now <= maximum;
end;
$$;
revoke all on function public.consume_auth_attempt(text,integer) from public, anon, authenticated;
grant execute on function public.consume_auth_attempt(text,integer) to service_role;

alter function public.recalculate_account_balance(uuid) security invoker;
alter function public.recalculate_goal_saved_amount(uuid) security invoker;
alter function public.trg_sync_transaction_balance() security invoker;
alter function public.trg_sync_goal_contribution() security invoker;
alter function public.trg_sync_account_transfer_balances() security invoker;
create policy prevent_shared_custom_categories on public.expense_categories
  as restrictive for insert to authenticated with check (not is_system and user_id = auth.uid());

-- Remove account dependencies before auth's cascading FK deletes accounts.
-- A failed deletion rolls back this cleanup in the same transaction.
create function public.cleanup_pennywise_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.recurring_payment_occurrences where user_id = old.id;
  delete from public.recurring_schedules where user_id = old.id;
  delete from public.goal_contributions where user_id = old.id;
  delete from public.recurring_contributions where user_id = old.id;
  delete from public.account_transfers where user_id = old.id;
  delete from public.transactions where user_id = old.id;
  return old;
end;
$$;
revoke all on function public.cleanup_pennywise_user() from public, anon, authenticated;
create trigger before_pennywise_user_delete before delete on auth.users
for each row execute function public.cleanup_pennywise_user();
commit;
