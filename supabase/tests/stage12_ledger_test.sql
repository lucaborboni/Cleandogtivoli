-- Clean Dog Club · tests for stage 12 (sales ledger behind the dashboard).
-- Run the whole file in the Supabase SQL editor. It works inside a transaction and rolls back,
-- so it leaves no data behind. It ends with "ALL STAGE 12 TESTS PASSED" or stops at the first failure.

begin;
do $$
declare st public.staff; ow public.staff; tk text := 'test-token-staff'; tko text := 'test-token-owner'; r jsonb; id1 bigint; id2 bigint; failed boolean; n0 int;
begin
  insert into public.staff (name, pin_hash) values ('Test staff', 'x') returning * into st;
  insert into public.staff (name, pin_hash, is_owner) values ('Test owner', 'x', true) returning * into ow;
  insert into public.staff_sessions (staff_id, token_hash, expires_at) values (st.id, app.hash_token(tk), now() + interval '1 hour');
  insert into public.staff_sessions (staff_id, token_hash, expires_at) values (ow.id, app.hash_token(tko), now() + interval '1 hour');
  select count(*) into n0 from public.ledger_sales where deleted_at is null;

  -- 1. No token, no ledger.
  failed := false; begin perform public.staff_ledger('nope'); exception when others then failed := sqlerrm = 'SESSION_EXPIRED'; end;
  assert failed, 'a wrong token is refused';

  -- 2. Add a sale: text is tidied, numbers rounded.
  r := public.staff_ledger_sale_save(tk, '{"date":"2026-12-23","first_name":"  Anna ","last_name":"Rossi   Test","kind":"Dog Wash","product":"Spot - Medio","qty":"1","revenue":"15","margin":"13.756","bag":"false","note":"bancomat"}');
  id1 := (r->>0)::bigint;
  assert r->>1 = '2026-12-23' and r->>2 = 'Anna' and r->>3 = 'Rossi Test' and (r->>7)::numeric = 15 and (r->>8)::numeric = 13.76 and (r->>10)::boolean = false, 'sale is saved tidy';
  r := public.staff_ledger_sale_save(tk, '{"date":"2026-12-22","first_name":"anna","last_name":"ROSSI test","kind":"Food","product":"Biscotto","revenue":5.5,"margin":2.13}');
  id2 := (r->>0)::bigint;
  assert (r->>6)::numeric = 1 and r->10 = 'null'::jsonb, 'quantity defaults to 1, bag stays empty';

  -- 3. Bad sales are refused.
  failed := false; begin perform public.staff_ledger_sale_save(tk, '{"date":"2026-12-23","kind":"Mix","revenue":5}'); exception when others then failed := sqlerrm = 'BAD_SALE'; end;
  assert failed, 'unknown kind is refused';
  failed := false; begin perform public.staff_ledger_sale_save(tk, '{"date":"ieri","kind":"Food","revenue":5}'); exception when others then failed := sqlerrm = 'BAD_SALE'; end;
  assert failed, 'bad date is refused';
  failed := false; begin perform public.staff_ledger_sale_save(tk, '{"date":"2026-12-23","kind":"Food","revenue":"abc"}'); exception when others then failed := sqlerrm = 'BAD_SALE'; end;
  assert failed, 'bad amount is refused';

  -- 4. Change a sale.
  r := public.staff_ledger_sale_save(tk, jsonb_build_object('id', id2, 'date', '2026-12-21', 'first_name', 'anna', 'last_name', 'ROSSI test', 'kind', 'Cosmesi', 'product', 'Shampoo', 'qty', 2, 'revenue', 18, 'margin', 7));
  assert (r->>0)::bigint = id2 and r->>1 = '2026-12-21' and r->>4 = 'Cosmesi' and (r->>7)::numeric = 18, 'sale is changed';
  failed := false; begin perform public.staff_ledger_sale_save(tk, '{"id":-5,"date":"2026-12-23","kind":"Food"}'); exception when others then failed := sqlerrm = 'SALE_NOT_FOUND'; end;
  assert failed, 'a sale that does not exist cannot be changed';

  -- 5. The ledger lists both, oldest first.
  r := public.staff_ledger(tk);
  assert jsonb_array_length(r->'sales') = n0 + 2 and r->>'staff' = 'Test staff' and (r->>'owner')::boolean = false, 'ledger lists the sales';

  -- 6. Remove and put back.
  perform public.staff_ledger_sale_delete(tk, id1);
  assert jsonb_array_length(public.staff_ledger(tk)->'sales') = n0 + 1, 'removed sale is not listed';
  failed := false; begin perform public.staff_ledger_sale_delete(tk, id1); exception when others then failed := sqlerrm = 'SALE_NOT_FOUND'; end;
  assert failed, 'cannot remove twice';
  perform public.staff_ledger_sale_delete(tk, id1, true);
  assert jsonb_array_length(public.staff_ledger(tk)->'sales') = n0 + 2, 'sale is back';

  -- 7. Customer details, and a rename that moves the sales (both spellings are one customer).
  r := public.staff_ledger_customer_save(tk, '{"key":"anna rossi test","first_name":"Anna","last_name":"Rossi Test","phone":"333 1234567","dog_name":"Luna","dog_size":"Medio"}');
  assert r->>'key' = 'anna rossi test' and (r->>'sales_moved')::int = 1, 'spelling is made the same on the other sale';
  r := public.staff_ledger_customer_save(tk, '{"key":"Anna Rossi Test","first_name":"Anna","last_name":"Bianchi Test","phone":"333 1234567","dog_name":"Luna"}');
  assert r->>'key' = 'anna bianchi test' and (r->>'sales_moved')::int = 2, 'rename moves both sales';
  assert (select count(*) from public.ledger_sales where app.ledger_key(first_name, last_name) = 'anna bianchi test') = 2
     and (select count(*) from public.ledger_customers where name_key = 'anna rossi test') = 0
     and (select dog_name from public.ledger_customers where name_key = 'anna bianchi test') = 'Luna', 'customer row follows the rename';
  failed := false; begin perform public.staff_ledger_customer_save(tk, '{"first_name":"  ","last_name":""}'); exception when others then failed := sqlerrm = 'BAD_CUSTOMER'; end;
  assert failed, 'a customer needs a name';

  -- 8. Import: owner only, bad rows skipped, replace empties first.
  failed := false; begin perform public.staff_ledger_import(tk, '[]'); exception when others then failed := sqlerrm = 'OWNER_ONLY'; end;
  assert failed, 'only the owner imports';
  r := public.staff_ledger_import(tko, '[{"date":"2023-10-14","first_name":"Tania","last_name":"Marra","kind":"Dog Wash","product":"Illimitato","qty":1,"revenue":225,"margin":225,"bag":"true"},
       {"date":"","kind":"Food"},{"date":"2023-10-14","kind":"Boh","revenue":1}]',
       '[{"first_name":"Tania","last_name":"Marra","dog_name":"Achille","dog_size":"Grande","phone":"393"},{"first_name":"","last_name":""}]', true);
  assert (r->>'sales')::int = 1 and (r->>'skipped')::int = 2 and (r->>'customers')::int = 1 and (r->>'total')::int = 1, 'import counts';
  assert (select count(*) from public.ledger_customers) = 1, 'replace emptied the customers';
  assert (select count(*) from public.audit_log where staff_id in (st.id, ow.id) and action like 'ledger_%') >= 8, 'every change is logged';
  raise notice 'ALL STAGE 12 TESTS PASSED';
end $$;
rollback;
