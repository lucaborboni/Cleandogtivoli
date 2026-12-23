-- Stage 12 · Sales ledger and business dashboard.
-- The shop's sales log (until now the "Consuntivo" sheet) and the customer notes live here.
-- Staff read and edit them from the dashboard page of the staff app, with the shift token. Every change is logged.

create table public.ledger_sales (
  id bigint generated always as identity primary key,
  sold_on date not null,
  first_name text not null default '',
  last_name text not null default '',
  kind text not null check (kind in ('Dog Wash', 'Food', 'Cosmesi', 'Accessorio', 'Online')),
  product text not null default '',
  qty numeric(9,2) not null default 1,
  revenue numeric(10,2) not null default 0,
  margin numeric(10,2) not null default 0,
  phone text not null default '',
  bag boolean,
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by text,
  updated_at timestamptz,
  updated_by text,
  deleted_at timestamptz,
  deleted_by text
);
create index ledger_sales_day_idx on public.ledger_sales (sold_on);

-- Details of a customer of the ledger. A customer is the name written on the sales: name_key joins the two.
create table public.ledger_customers (
  id bigint generated always as identity primary key,
  name_key text not null unique,
  first_name text not null default '',
  last_name text not null default '',
  phone text not null default '',
  email text not null default '',
  dog_name text not null default '',
  dog_size text not null default '',
  note text not null default '',
  updated_at timestamptz not null default now(),
  updated_by text
);

alter table public.ledger_sales enable row level security;
alter table public.ledger_customers enable row level security;
revoke all on table public.ledger_sales from anon, authenticated;
revoke all on table public.ledger_customers from anon, authenticated;

create function app.ledger_text(p text, p_max int) returns text language sql immutable set search_path = '' as $$
  select left(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')), p_max)
$$;

-- The same person written with different capitals or spaces is one customer.
create function app.ledger_key(p_first text, p_last text) returns text language sql immutable set search_path = '' as $$
  select lower(btrim(regexp_replace(coalesce(p_first, '') || ' ' || coalesce(p_last, ''), '\s+', ' ', 'g')))
$$;

-- Reads one sale sent by the app and checks it. Raises BAD_SALE when something is missing or out of range.
create function app.ledger_row(p jsonb) returns public.ledger_sales language plpgsql stable set search_path = '' as $$
declare r public.ledger_sales;
begin
  begin
    r.sold_on := (p->>'date')::date;
    r.qty := coalesce(nullif(btrim(p->>'qty'), '')::numeric, 1);
    r.revenue := round(coalesce(nullif(btrim(p->>'revenue'), '')::numeric, 0), 2);
    r.margin := round(coalesce(nullif(btrim(p->>'margin'), '')::numeric, 0), 2);
  exception when others then raise exception 'BAD_SALE';
  end;
  r.kind := btrim(coalesce(p->>'kind', ''));
  if r.sold_on is null or r.sold_on < date '2020-01-01' or r.sold_on > (now() + interval '366 days')::date
     or r.kind not in ('Dog Wash', 'Food', 'Cosmesi', 'Accessorio', 'Online')
     or r.qty < 0 or r.qty > 100000 or abs(r.revenue) > 1000000 or abs(r.margin) > 1000000 then
    raise exception 'BAD_SALE';
  end if;
  r.first_name := app.ledger_text(p->>'first_name', 120);
  r.last_name := app.ledger_text(p->>'last_name', 120);
  r.product := app.ledger_text(p->>'product', 200);
  r.phone := app.ledger_text(p->>'phone', 40);
  r.note := app.ledger_text(p->>'note', 300);
  r.bag := case lower(coalesce(p->>'bag', '')) when 'true' then true when 'false' then false end;
  return r;
end $$;

-- A sale as the app reads it: [id, date, first name, last name, kind, product, qty, revenue, margin, phone, bag, note].
create function app.ledger_json(l public.ledger_sales) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_array(l.id, l.sold_on, l.first_name, l.last_name, l.kind, l.product, l.qty, l.revenue, l.margin, l.phone, l.bag, l.note)
$$;

-- Everything the dashboard needs, in one call.
create function public.staff_ledger(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  return jsonb_build_object(
    'today', app.local_time(now())::date, 'staff', s.name, 'owner', s.is_owner,
    'sales', (select coalesce(jsonb_agg(app.ledger_json(l) order by l.sold_on, l.id), '[]'::jsonb)
                from public.ledger_sales l where l.deleted_at is null),
    'customers', (select coalesce(jsonb_agg(jsonb_build_object('key', c.name_key, 'first_name', c.first_name, 'last_name', c.last_name,
                    'phone', c.phone, 'email', c.email, 'dog_name', c.dog_name, 'dog_size', c.dog_size, 'note', c.note)), '[]'::jsonb)
                    from public.ledger_customers c));
end $$;

-- Adds a sale (no id) or changes one (with id). Returns the sale as saved.
create function public.staff_ledger_sale_save(p_token text, p_sale jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token); r public.ledger_sales := app.ledger_row(p_sale);
        v_id bigint; v_old public.ledger_sales; v_out public.ledger_sales;
begin
  begin v_id := nullif(p_sale->>'id', '')::bigint; exception when others then raise exception 'BAD_SALE'; end;
  if v_id is null then
    insert into public.ledger_sales (sold_on, first_name, last_name, kind, product, qty, revenue, margin, phone, bag, note, created_by)
    values (r.sold_on, r.first_name, r.last_name, r.kind, r.product, r.qty, r.revenue, r.margin, r.phone, r.bag, r.note, s.name)
    returning * into v_out;
    insert into public.audit_log (staff_id, staff_name, action, details)
    values (s.id, s.name, 'ledger_sale_added', jsonb_build_object('sale', app.ledger_json(v_out)));
  else
    select * into v_old from public.ledger_sales where id = v_id and deleted_at is null for update;
    if not found then raise exception 'SALE_NOT_FOUND'; end if;
    update public.ledger_sales
       set sold_on = r.sold_on, first_name = r.first_name, last_name = r.last_name, kind = r.kind, product = r.product, qty = r.qty,
           revenue = r.revenue, margin = r.margin, phone = r.phone, bag = r.bag, note = r.note, updated_at = now(), updated_by = s.name
     where id = v_id returning * into v_out;
    insert into public.audit_log (staff_id, staff_name, action, details)
    values (s.id, s.name, 'ledger_sale_changed', jsonb_build_object('before', app.ledger_json(v_old), 'after', app.ledger_json(v_out)));
  end if;
  return app.ledger_json(v_out);
end $$;

-- Removes a sale from the ledger, or puts it back (p_undo). Nothing is erased: the row is only marked.
create function public.staff_ledger_sale_delete(p_token text, p_id bigint, p_undo boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token); v_out public.ledger_sales;
begin
  if coalesce(p_undo, false) then
    update public.ledger_sales set deleted_at = null, deleted_by = null where id = p_id and deleted_at is not null returning * into v_out;
  else
    update public.ledger_sales set deleted_at = now(), deleted_by = s.name where id = p_id and deleted_at is null returning * into v_out;
  end if;
  if not found then raise exception 'SALE_NOT_FOUND'; end if;
  insert into public.audit_log (staff_id, staff_name, action, details)
  values (s.id, s.name, case when coalesce(p_undo, false) then 'ledger_sale_restored' else 'ledger_sale_removed' end,
          jsonb_build_object('sale', app.ledger_json(v_out)));
  return app.ledger_json(v_out);
end $$;

-- Saves the details of a customer. When the name changes, every sale written under the old name follows,
-- so two spellings of the same person can be joined by giving them the same name.
-- p_customer: { key (the name as it was, optional), first_name, last_name, phone, email, dog_name, dog_size, note }.
create function public.staff_ledger_customer_save(p_token text, p_customer jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
        v_first text := app.ledger_text(p_customer->>'first_name', 120); v_last text := app.ledger_text(p_customer->>'last_name', 120);
        v_old text := nullif(app.ledger_key(p_customer->>'key', ''), ''); v_new text := app.ledger_key(v_first, v_last); v_moved int := 0;
begin
  if v_new = '' then raise exception 'BAD_CUSTOMER'; end if;
  if v_old is not null and v_old <> v_new then
    update public.ledger_sales set first_name = v_first, last_name = v_last, updated_at = now(), updated_by = s.name
     where deleted_at is null and app.ledger_key(first_name, last_name) = v_old;
    get diagnostics v_moved = row_count;
    if exists (select 1 from public.ledger_customers where name_key = v_new) then
      delete from public.ledger_customers where name_key = v_old;
    else
      update public.ledger_customers set name_key = v_new where name_key = v_old;
    end if;
  elsif v_old is not null then
    -- same person, capitals or spaces corrected
    update public.ledger_sales set first_name = v_first, last_name = v_last
     where deleted_at is null and app.ledger_key(first_name, last_name) = v_old and (first_name, last_name) is distinct from (v_first, v_last);
    get diagnostics v_moved = row_count;
  end if;
  insert into public.ledger_customers (name_key, first_name, last_name, phone, email, dog_name, dog_size, note, updated_by)
  values (v_new, v_first, v_last, app.ledger_text(p_customer->>'phone', 40), app.ledger_text(p_customer->>'email', 120),
          app.ledger_text(p_customer->>'dog_name', 80), app.ledger_text(p_customer->>'dog_size', 40), app.ledger_text(p_customer->>'note', 500), s.name)
  on conflict (name_key) do update
    set first_name = excluded.first_name, last_name = excluded.last_name, phone = excluded.phone, email = excluded.email,
        dog_name = excluded.dog_name, dog_size = excluded.dog_size, note = excluded.note, updated_at = now(), updated_by = excluded.updated_by;
  insert into public.audit_log (staff_id, staff_name, action, details)
  values (s.id, s.name, 'ledger_customer_saved', jsonb_build_object('from', v_old, 'to', v_new, 'sales_moved', v_moved));
  return jsonb_build_object('key', v_new, 'sales_moved', v_moved);
end $$;

-- Owner only: loads sales and customers read from the Excel file, in pieces of at most 1000 sales.
-- p_replace empties the ledger first (send it with the first piece only). Rows that cannot be read are skipped and counted.
create function public.staff_ledger_import(p_token text, p_rows jsonb, p_customers jsonb default null, p_replace boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.owner_auth(p_token); e jsonb; r public.ledger_sales; v_ok int := 0; v_bad int := 0; v_cust int := 0; v_key text;
begin
  if jsonb_typeof(coalesce(p_rows, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_rows, '[]'::jsonb)) > 1000
     or jsonb_typeof(coalesce(p_customers, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_customers, '[]'::jsonb)) > 5000 then
    raise exception 'BAD_FILE';
  end if;
  if coalesce(p_replace, false) then
    delete from public.ledger_sales where true;
    delete from public.ledger_customers where true;
  end if;
  for e in select value from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    begin
      r := app.ledger_row(e);
      insert into public.ledger_sales (sold_on, first_name, last_name, kind, product, qty, revenue, margin, phone, bag, note, created_by)
      values (r.sold_on, r.first_name, r.last_name, r.kind, r.product, r.qty, r.revenue, r.margin, r.phone, r.bag, r.note, 'Excel');
      v_ok := v_ok + 1;
    exception when others then v_bad := v_bad + 1;
    end;
  end loop;
  for e in select value from jsonb_array_elements(coalesce(p_customers, '[]'::jsonb)) loop
    v_key := app.ledger_key(e->>'first_name', e->>'last_name');
    continue when v_key = '';
    insert into public.ledger_customers (name_key, first_name, last_name, phone, email, dog_name, dog_size, note, updated_by)
    values (v_key, app.ledger_text(e->>'first_name', 120), app.ledger_text(e->>'last_name', 120), app.ledger_text(e->>'phone', 40),
            app.ledger_text(e->>'email', 120), app.ledger_text(e->>'dog_name', 80), app.ledger_text(e->>'dog_size', 40),
            app.ledger_text(e->>'note', 500), 'Excel')
    on conflict (name_key) do nothing;
    v_cust := v_cust + 1;
  end loop;
  insert into public.audit_log (staff_id, staff_name, action, details)
  values (s.id, s.name, 'ledger_imported', jsonb_build_object('sales', v_ok, 'skipped', v_bad, 'customers', v_cust, 'replaced', coalesce(p_replace, false)));
  return jsonb_build_object('sales', v_ok, 'skipped', v_bad, 'customers', v_cust,
                            'total', (select count(*) from public.ledger_sales where deleted_at is null));
end $$;

revoke all on function public.staff_ledger(text) from public;
grant execute on function public.staff_ledger(text) to anon, authenticated;
revoke all on function public.staff_ledger_sale_save(text, jsonb) from public;
grant execute on function public.staff_ledger_sale_save(text, jsonb) to anon, authenticated;
revoke all on function public.staff_ledger_sale_delete(text, bigint, boolean) from public;
grant execute on function public.staff_ledger_sale_delete(text, bigint, boolean) to anon, authenticated;
revoke all on function public.staff_ledger_customer_save(text, jsonb) from public;
grant execute on function public.staff_ledger_customer_save(text, jsonb) to anon, authenticated;
revoke all on function public.staff_ledger_import(text, jsonb, jsonb, boolean) from public;
grant execute on function public.staff_ledger_import(text, jsonb, jsonb, boolean) to anon, authenticated;
notify pgrst, 'reload schema';
