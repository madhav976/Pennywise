-- Run with an administrative connection only in disposable staging.
-- All fixtures and mutations are rolled back. Requires two existing test users.
begin;
do $$
declare
  ids uuid[];
  own_id uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
begin
  select array_agg(id) into ids from (select id from auth.users order by id limit 2) u;
  if coalesce(cardinality(ids),0) <> 2 then raise exception 'Create two staging users'; end if;
  insert into public.accounts(id,user_id,name,account_type,opening_balance)
    values(own_id,ids[1],'Isolation A','cash',10),(other_id,ids[2],'Isolation B','cash',20);
  perform set_config('request.jwt.claim.sub',ids[1]::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',ids[1],'role','authenticated')::text,true);
  set local role authenticated;
  if not exists(select from public.accounts where id=own_id)
     or exists(select from public.accounts where id=other_id)
     or exists(select from public.profiles where id=ids[2]) then
    raise exception 'Unexpected visibility';
  end if;
  update public.accounts set name='Disallowed' where id=other_id;
  if found then raise exception 'Cross-user update permitted'; end if;
  if public.recalculate_account_balance(other_id) <> 0 then
    raise exception 'Cross-user balance returned';
  end if;
  begin
    insert into public.accounts(user_id,name,account_type) values(ids[2],'Disallowed','cash');
    raise exception 'Cross-user insert permitted';
  exception when insufficient_privilege then null;
  end;
  if has_function_privilege('authenticated','public.consume_auth_attempt(text,integer)','execute')
    then raise exception 'Limiter accessible to user'; end if;
  reset role;
end;
$$;
rollback;
