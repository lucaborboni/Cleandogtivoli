-- Stage 19 · Income statement in the business dashboard.
-- Revenues and cost of goods come from the sales ledger. The other lines (INPS, fixed costs, utilities, marketing,
-- investments, the dog wash unit, debt repayment) are kept here, one amount per month and line.
-- month is 'YYYY-MM', or 'pre' for what was spent before opening. estimate marks an amount still to be confirmed.

create table public.ledger_costs (
  month text not null check (month = 'pre' or month ~ '^20\d\d-(0[1-9]|1[0-2])$'),
  line text not null check (line in ('inps', 'opex', 'utilities', 'marketing', 'capex', 'unit', 'debt')),
  amount numeric(10,2) not null default 0,
  estimate boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (month, line)
);
create table public.ledger_meta (
  key text primary key check (key in ('tax_rate', 'coeff')),
  value numeric not null
);
insert into public.ledger_meta (key, value) values ('tax_rate', 0.05), ('coeff', 0.4);

alter table public.ledger_costs enable row level security;
alter table public.ledger_meta enable row level security;
revoke all on table public.ledger_costs from anon, authenticated;
revoke all on table public.ledger_meta from anon, authenticated;

-- Replaces every cost with the rows given as [month, line, amount, estimate]. Rows that do not fit are skipped.
create function app.ledger_costs_replace(p_costs jsonb, p_tax numeric, p_coeff numeric, p_by text) returns int
language plpgsql set search_path = '' as $$
declare e jsonb; n int := 0;
begin
  if jsonb_typeof(p_costs) <> 'array' or jsonb_array_length(p_costs) > 3000 then raise exception 'BAD_FILE'; end if;
  delete from public.ledger_costs where true;
  for e in select value from jsonb_array_elements(p_costs) loop
    begin
      insert into public.ledger_costs (month, line, amount, estimate, updated_by)
      values (e->>0, e->>1, round((e->>2)::numeric, 2), coalesce((e->>3)::boolean, false), p_by)
      on conflict (month, line) do update set amount = excluded.amount, estimate = excluded.estimate;
      n := n + 1;
    exception when others then null;
    end;
  end loop;
  if p_tax between 0 and 1 then update public.ledger_meta set value = p_tax where key = 'tax_rate'; end if;
  if p_coeff between 0 and 1 then update public.ledger_meta set value = p_coeff where key = 'coeff'; end if;
  return n;
end $$;

create function public.staff_ledger_costs(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  return jsonb_build_object(
    'costs', (select coalesce(jsonb_agg(jsonb_build_array(c.month, c.line, c.amount, c.estimate)), '[]'::jsonb) from public.ledger_costs c),
    'tax_rate', (select value from public.ledger_meta where key = 'tax_rate'),
    'coeff', (select value from public.ledger_meta where key = 'coeff'));
end $$;

-- Sets one amount. Every change is logged with the staff name.
create function public.staff_ledger_cost_save(p_token text, p_month text, p_line text, p_amount numeric, p_estimate boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token); v_old numeric;
begin
  if p_amount is null or abs(p_amount) > 1000000 then raise exception 'BAD_COST'; end if;
  select amount into v_old from public.ledger_costs where month = p_month and line = p_line;
  begin
    insert into public.ledger_costs (month, line, amount, estimate, updated_by)
    values (p_month, p_line, round(p_amount, 2), coalesce(p_estimate, false), s.name)
    on conflict (month, line) do update set amount = excluded.amount, estimate = excluded.estimate, updated_at = now(), updated_by = excluded.updated_by;
  exception when check_violation then raise exception 'BAD_COST';
  end;
  insert into public.audit_log (staff_id, staff_name, action, details)
  values (s.id, s.name, 'ledger_cost_saved', jsonb_build_object('month', p_month, 'line', p_line, 'amount', round(p_amount, 2), 'was', v_old, 'estimate', coalesce(p_estimate, false)));
end $$;

-- The owner loads the costs read from the Excel file: they replace the ones here.
create function public.staff_ledger_costs_import(p_token text, p_costs jsonb, p_tax numeric default null, p_coeff numeric default null) returns int
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.owner_auth(p_token); n int;
begin
  n := app.ledger_costs_replace(p_costs, p_tax, p_coeff, 'Excel');
  insert into public.audit_log (staff_id, staff_name, action, details)
  values (s.id, s.name, 'ledger_costs_imported', jsonb_build_object('costs', n));
  return n;
end $$;

revoke all on function public.staff_ledger_costs(text), public.staff_ledger_cost_save(text, text, text, numeric, boolean),
  public.staff_ledger_costs_import(text, jsonb, numeric, numeric) from public, anon, authenticated;
grant execute on function public.staff_ledger_costs(text), public.staff_ledger_cost_save(text, text, text, numeric, boolean),
  public.staff_ledger_costs_import(text, jsonb, numeric, numeric) to anon, authenticated;

notify pgrst, 'reload schema';
