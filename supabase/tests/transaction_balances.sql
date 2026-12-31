-- Requires two profiles. No existing account, transaction or balance is modified.
-- All fixtures live inside a transaction which is always rolled back.
begin;
do $test$
declare
  owners uuid[];
  mine uuid := gen_random_uuid();
  theirs uuid := gen_random_uuid();
  expense uuid := gen_random_uuid();
  income uuid := gen_random_uuid();
begin
  select array_agg(id) into owners from (select id from public.profiles order by id limit 2) p;
  if cardinality(owners) is distinct from 2 then raise exception 'Two profiles required'; end if;
  insert into public.accounts (id,user_id,name,account_type,opening_balance,current_balance)
    values (mine,owners[1],'Balance test A','cash',100,100),
           (theirs,owners[2],'Balance test B','cash',50,50);

  perform set_config('request.jwt.claim.sub', owners[1]::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub',owners[1],'role','authenticated')::text, true);
  set local role authenticated;

  insert into public.transactions (id,user_id,account_id,title,amount,transaction_type,category,transaction_date)
    values (expense,owners[1],mine,'Test expense',12.75,'expense','Food',current_date);
  if (select current_balance from public.accounts where id=mine) is distinct from 87.25 then
    raise exception 'Expense did not debit the account';
  end if;
  insert into public.transactions (id,user_id,account_id,title,amount,transaction_type,category,transaction_date)
    values (income,owners[1],mine,'Test income',24.50,'income','Salary',current_date);
  if (select current_balance from public.accounts where id=mine) is distinct from 111.75 then
    raise exception 'Income did not credit the account';
  end if;
  update public.transactions set amount=14.25 where id=expense;
  if (select current_balance from public.accounts where id=mine) is distinct from 110.25 then
    raise exception 'Expense edit did not update balance';
  end if;
  delete from public.transactions where id in (expense,income);
  if (select current_balance from public.accounts where id=mine) is distinct from 100 then
    raise exception 'Deleting transactions did not restore balance';
  end if;
  if public.recalculate_account_balance(theirs) is distinct from 0 then
    raise exception 'Another owner balance was disclosed';
  end if;
  begin
    insert into public.transactions (user_id,account_id,title,amount,transaction_type,category,transaction_date)
      values (owners[1],theirs,'Forbidden',1,'expense','Food',current_date);
    raise exception 'Cross-account transaction was allowed';
  exception when insufficient_privilege then null;
  end;
  reset role;
  if (select current_balance from public.accounts where id=theirs) is distinct from 50 then
    raise exception 'Another owner balance changed';
  end if;
end
$test$;
rollback;
