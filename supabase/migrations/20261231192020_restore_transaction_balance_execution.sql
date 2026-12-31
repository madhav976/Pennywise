-- The balance trigger runs as the caller, so it needs EXECUTE on its helper.
-- Keep ownership checks in the existing row-level policies, including for RPCs.
alter function public.recalculate_account_balance(uuid) security invoker;
revoke execute on function public.recalculate_account_balance(uuid) from public, anon;
grant execute on function public.recalculate_account_balance(uuid) to authenticated;
