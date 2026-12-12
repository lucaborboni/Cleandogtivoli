-- Clean Dog Club · Stage 1 (core): members, paws, points, vouchers, staff operations, undo.
-- Balances are never stored: they are always calculated from the entries below.

create extension if not exists pgcrypto with schema extensions;
create schema if not exists app;

-- ---------------------------------------------------------------- settings
create table public.settings (
  key text primary key,
  value numeric not null,
  label text not null,
  updated_at timestamptz not null default now()
);
insert into public.settings (key, value, label) values
  ('paws_for_free_wash', 5, 'Zampe per il lavaggio gratis'),
  ('paw_expiry_months', 8, 'Scadenza zampe (mesi)'),
  ('free_wash_valid_months', 2, 'Validità del lavaggio gratis (mesi)'),
  ('point_expiry_months', 12, 'Scadenza punti (mesi)'),
  ('points_per_euro_friend', 1, 'Punti per €1, livello Friend'),
  ('points_per_euro_club', 1.5, 'Punti per €1, livello Club'),
  ('points_per_euro_ambassador', 2, 'Punti per €1, livello Ambassador'),
  ('voucher_points', 100, 'Punti per un buono'),
  ('voucher_amount', 5, 'Valore del buono (€)'),
  ('voucher_min_spend', 25, 'Spesa minima per il buono (€)'),
  ('level_club_threshold', 200, 'Livello Club da (€)'),
  ('level_ambassador_threshold', 500, 'Livello Ambassador da (€)'),
  ('wash_price_small', 15, 'Lavaggio taglia piccola (€)'),
  ('wash_price_medium', 20, 'Lavaggio taglia media (€)'),
  ('wash_price_large', 25, 'Lavaggio taglia grande (€)'),
  ('expiry_notice_days', 30, 'Giorni prima della scadenza in cui mostrarla'),
  ('max_coins_per_visit', 4, 'Gettoni massimi per visita'),
  ('staff_session_hours', 12, 'Durata del turno staff (ore)'),
  ('staff_pin_max_attempts', 5, 'Tentativi PIN prima del blocco'),
  ('staff_pin_lock_minutes', 10, 'Durata del blocco PIN (minuti)');

-- ---------------------------------------------------------------- people
create table public.members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  member_no text not null unique,
  qr_token text not null unique,
  name text not null,
  email text,
  phone text,
  phone_norm text,
  language text not null default 'it' check (language in ('it','en')),
  level text not null default 'friend' check (level in ('friend','club','ambassador')),
  level_ends_at date,
  friend_code text not null unique,
  invited_by uuid references public.members(id),
  privacy_consent_at timestamptz not null,
  marketing_consent_at timestamptz,
  created_at timestamptz not null default now()
);
create index members_phone_norm_idx on public.members (phone_norm);

create table public.dogs (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  name text not null,
  size text check (size in ('small','medium','large')),
  coat text,
  breed text,
  birthday date,
  wash_rhythm_weeks int,
  created_at timestamptz not null default now()
);
create index dogs_member_idx on public.dogs (member_id);

create table public.staff (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  pin_hash text not null,
  is_owner boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.staff_config (
  id int primary key default 1 check (id = 1),
  device_code_hash text
);
insert into public.staff_config (id) values (1);

create table public.staff_sessions (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz
);

create table public.staff_login_attempts (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  ok boolean not null
);

-- ---------------------------------------------------------------- till visits and entries
create table public.vouchers (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  requested_at timestamptz not null default now(),
  requested_by text not null default 'member' check (requested_by in ('member','staff')),
  cancelled_at timestamptz,
  confirmed_at timestamptz,
  confirmed_by uuid references public.staff(id),
  amount numeric not null,
  points_cost int not null,
  operation_id uuid
);
create index vouchers_member_idx on public.vouchers (member_id);

create table public.free_washes (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  dog_id uuid references public.dogs(id) on delete set null,
  unlocked_at timestamptz not null,
  expires_at timestamptz not null,
  unlocked_operation_id uuid,
  used_at timestamptz,
  used_operation_id uuid,
  voided_at timestamptz
);
create index free_washes_member_idx on public.free_washes (member_id);

create table public.operations (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity unique,
  member_id uuid not null references public.members(id) on delete cascade,
  dog_id uuid references public.dogs(id) on delete set null,
  staff_id uuid not null references public.staff(id),
  created_at timestamptz not null default now(),
  coins int not null default 0,
  wash_price numeric not null default 0,
  boutique_total numeric not null default 0,
  points_rate numeric not null default 1,
  voucher_id uuid references public.vouchers(id),
  free_wash_id uuid references public.free_washes(id),
  undone_at timestamptz,
  undone_by uuid references public.staff(id)
);
create index operations_member_idx on public.operations (member_id, seq desc);

create table public.paw_entries (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  dog_id uuid references public.dogs(id) on delete set null,
  earned_at timestamptz not null,
  source text not null check (source in ('wash','friend','correction')),
  expires_at timestamptz not null,
  operation_id uuid references public.operations(id) on delete cascade,
  free_wash_id uuid references public.free_washes(id) on delete set null,
  voided_at timestamptz
);
create index paw_entries_member_idx on public.paw_entries (member_id);

create table public.point_entries (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  created_at timestamptz not null,
  points int not null,
  source text not null check (source in ('purchase','friend','voucher','correction')),
  expires_at timestamptz,
  operation_id uuid references public.operations(id) on delete cascade,
  voucher_id uuid references public.vouchers(id) on delete set null,
  voided_at timestamptz
);
create index point_entries_member_idx on public.point_entries (member_id);

-- Which earned points a voucher used up (oldest first).
create table public.point_allocations (
  spend_entry_id uuid not null references public.point_entries(id) on delete cascade,
  lot_entry_id uuid not null references public.point_entries(id) on delete cascade,
  points int not null check (points > 0),
  primary key (spend_entry_id, lot_entry_id)
);
create index point_allocations_lot_idx on public.point_allocations (lot_entry_id);

create table public.level_progress_entries (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  created_at timestamptz not null,
  amount numeric not null,
  source text not null check (source in ('wash','purchase','head_start','challenge','friends')),
  operation_id uuid references public.operations(id) on delete cascade,
  voided_at timestamptz
);
create index level_progress_member_idx on public.level_progress_entries (member_id);

create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  staff_id uuid,
  staff_name text,
  action text not null,
  member_id uuid,
  operation_id uuid,
  details jsonb
);

-- No direct access from the apps: everything goes through the functions below.
do $$
declare t text;
begin
  foreach t in array array['settings','members','dogs','staff','staff_config','staff_sessions','staff_login_attempts',
    'vouchers','free_washes','operations','paw_entries','point_entries','point_allocations','level_progress_entries','audit_log']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- rule helpers (schema app, not reachable from the apps)
create function app.setting(p_key text) returns numeric
language sql stable set search_path = '' as $$
  select value from public.settings where key = p_key
$$;

create function app.hash_token(p_token text) returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(p_token, 'sha256'), 'hex')
$$;

-- Earned points still valid at p_now, with what is left of each after vouchers.
create function app.point_lots(p_member uuid, p_now timestamptz)
returns table (id uuid, created_at timestamptz, expires_at timestamptz, remaining int)
language sql stable set search_path = '' as $$
  select l.id, l.created_at, l.expires_at,
         (l.points - coalesce((select sum(a.points) from public.point_allocations a
                                join public.point_entries s on s.id = a.spend_entry_id
                               where a.lot_entry_id = l.id and s.voided_at is null), 0))::int
    from public.point_entries l
   where l.member_id = p_member and l.points > 0 and l.voided_at is null and l.expires_at > p_now
$$;

create function app.member_state(p_member uuid, p_now timestamptz default now()) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  m public.members; d public.dogs;
  v_need int := app.setting('paws_for_free_wash')::int;
  v_cost int := app.setting('voucher_points')::int;
  v_notice interval := make_interval(days => app.setting('expiry_notice_days')::int);
  v_paws int; v_oldest timestamptz; v_bal int; v_exp_pts int; v_exp_at timestamptz;
  v_pending jsonb; v_fw jsonb; v_last timestamptz;
begin
  select * into m from public.members where id = p_member;
  if not found then return null; end if;
  select * into d from public.dogs where member_id = p_member order by created_at limit 1;
  select count(*), min(expires_at) into v_paws, v_oldest from public.paw_entries
   where member_id = p_member and voided_at is null and free_wash_id is null and expires_at > p_now;
  select coalesce(sum(remaining), 0) into v_bal from app.point_lots(p_member, p_now);
  select coalesce(sum(remaining), 0), min(expires_at) into v_exp_pts, v_exp_at
    from app.point_lots(p_member, p_now) where remaining > 0 and expires_at <= p_now + v_notice;
  select jsonb_build_object('id', id, 'requested_at', requested_at) into v_pending from public.vouchers
   where member_id = p_member and confirmed_at is null and cancelled_at is null order by requested_at limit 1;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'unlocked_at', unlocked_at, 'expires_at', expires_at,
           'expiring_soon', expires_at <= p_now + v_notice) order by expires_at), '[]'::jsonb) into v_fw
    from public.free_washes
   where member_id = p_member and voided_at is null and used_at is null and expires_at > p_now;
  select max(created_at) into v_last from public.operations
   where member_id = p_member and undone_at is null and (coins > 0 or free_wash_id is not null);
  return jsonb_build_object(
    'now', p_now,
    'member', jsonb_build_object('id', m.id, 'member_no', m.member_no, 'name', m.name, 'email', m.email, 'phone', m.phone,
       'language', m.language, 'level', m.level, 'friend_code', m.friend_code),
    'dog', jsonb_build_object('id', d.id, 'name', d.name, 'size', d.size,
       'wash_price', case when d.size is null then null else app.setting('wash_price_' || d.size) end),
    'paws', jsonb_build_object('count', v_paws, 'needed', v_need,
       'oldest_expires_at', case when v_oldest <= p_now + v_notice then v_oldest end),
    'free_washes', v_fw,
    'points', jsonb_build_object('balance', v_bal, 'rate', app.setting('points_per_euro_' || m.level),
       'vouchers_ready', v_bal / v_cost,
       'expiring', case when v_exp_pts > 0 then jsonb_build_object('points', v_exp_pts, 'at', v_exp_at) end),
    'voucher', jsonb_build_object('pending', v_pending, 'points_cost', v_cost,
       'amount', app.setting('voucher_amount'), 'min_spend', app.setting('voucher_min_spend')),
    'rules', jsonb_build_object('free_wash_valid_months', app.setting('free_wash_valid_months'),
       'paw_expiry_months', app.setting('paw_expiry_months'), 'point_expiry_months', app.setting('point_expiry_months'),
       'max_coins', app.setting('max_coins_per_visit')),
    'last_wash_at', v_last
  );
end $$;

-- One till visit. Every rule about earning and spending lives here.
create function app.confirm_operation(p_member uuid, p_staff uuid, p_coins int, p_total numeric,
  p_apply_voucher boolean, p_use_free_wash boolean, p_now timestamptz default now()) returns jsonb
language plpgsql set search_path = '' as $$
declare
  m public.members; d public.dogs; s public.staff;
  v_op uuid := gen_random_uuid();
  v_need int := app.setting('paws_for_free_wash')::int;
  v_cost int := app.setting('voucher_points')::int;
  v_amount numeric := app.setting('voucher_amount');
  v_min numeric := app.setting('voucher_min_spend');
  v_rate numeric; v_price numeric := 0; v_pts int := 0; v_bal int;
  v_voucher uuid; v_fw uuid; v_spend uuid; v_left int; v_take int; v_unlocked int := 0; v_new_fw uuid;
  lot record;
begin
  p_coins := coalesce(p_coins, 0);
  p_total := round(coalesce(p_total, 0), 2);
  p_apply_voucher := coalesce(p_apply_voucher, false);
  p_use_free_wash := coalesce(p_use_free_wash, false);
  select * into m from public.members where id = p_member for update;
  if not found then raise exception 'MEMBER_NOT_FOUND'; end if;
  select * into s from public.staff where id = p_staff and active;
  if not found then raise exception 'STAFF_NOT_FOUND'; end if;
  if p_coins < 0 or p_coins > app.setting('max_coins_per_visit') then raise exception 'BAD_COINS'; end if;
  if p_total < 0 or p_total > 5000 then raise exception 'BAD_TOTAL'; end if;
  if p_coins = 0 and p_total = 0 and not p_use_free_wash then raise exception 'NOTHING_TO_SAVE'; end if;
  select * into d from public.dogs where member_id = p_member order by created_at limit 1;
  if (p_coins > 0 or p_use_free_wash) and d.size is null then raise exception 'DOG_SIZE_REQUIRED'; end if;
  if d.size is not null then v_price := app.setting('wash_price_' || d.size); end if;
  v_rate := app.setting('points_per_euro_' || m.level);

  if p_apply_voucher then
    if p_total < v_min then raise exception 'VOUCHER_MIN_SPEND'; end if;
    select coalesce(sum(remaining), 0) into v_bal from app.point_lots(p_member, p_now);
    if v_bal < v_cost then raise exception 'VOUCHER_NO_POINTS'; end if;
  end if;

  insert into public.operations (id, member_id, dog_id, staff_id, created_at, coins, wash_price, boutique_total, points_rate)
  values (v_op, p_member, d.id, p_staff, p_now, p_coins, v_price, p_total, v_rate);

  -- A free wash is used: it earns no paw.
  if p_use_free_wash then
    select id into v_fw from public.free_washes
     where member_id = p_member and voided_at is null and used_at is null and expires_at > p_now
     order by expires_at limit 1;
    if v_fw is null then raise exception 'NO_FREE_WASH'; end if;
    update public.free_washes set used_at = p_now, used_operation_id = v_op where id = v_fw;
    update public.operations set free_wash_id = v_fw where id = v_op;
  end if;

  -- Paid washes: 1 paw each; every full set of paws becomes a free wash.
  if p_coins > 0 then
    insert into public.paw_entries (member_id, dog_id, earned_at, source, expires_at, operation_id)
    select p_member, d.id, p_now, 'wash', p_now + make_interval(months => app.setting('paw_expiry_months')::int), v_op
      from generate_series(1, p_coins);
    loop
      exit when (select count(*) from public.paw_entries
                  where member_id = p_member and voided_at is null and free_wash_id is null and expires_at > p_now) < v_need;
      insert into public.free_washes (member_id, dog_id, unlocked_at, expires_at, unlocked_operation_id)
      values (p_member, d.id, p_now, p_now + make_interval(months => app.setting('free_wash_valid_months')::int), v_op)
      returning id into v_new_fw;
      update public.paw_entries set free_wash_id = v_new_fw
       where id in (select id from public.paw_entries
                     where member_id = p_member and voided_at is null and free_wash_id is null and expires_at > p_now
                     order by expires_at, earned_at, id limit v_need);
      v_unlocked := v_unlocked + 1;
    end loop;
    insert into public.level_progress_entries (member_id, created_at, amount, source, operation_id)
    values (p_member, p_now, p_coins * v_price, 'wash', v_op);
  end if;

  -- Voucher: uses points the member already had, oldest first.
  if p_apply_voucher then
    select id into v_voucher from public.vouchers
     where member_id = p_member and confirmed_at is null and cancelled_at is null order by requested_at limit 1;
    if v_voucher is null then
      insert into public.vouchers (member_id, requested_at, requested_by, amount, points_cost)
      values (p_member, p_now, 'staff', v_amount, v_cost) returning id into v_voucher;
    end if;
    insert into public.point_entries (member_id, created_at, points, source, operation_id, voucher_id)
    values (p_member, p_now, -v_cost, 'voucher', v_op, v_voucher) returning id into v_spend;
    v_left := v_cost;
    for lot in select * from app.point_lots(p_member, p_now) where remaining > 0 order by expires_at, created_at, id loop
      exit when v_left <= 0;
      v_take := least(lot.remaining, v_left);
      insert into public.point_allocations (spend_entry_id, lot_entry_id, points) values (v_spend, lot.id, v_take);
      v_left := v_left - v_take;
    end loop;
    update public.vouchers set confirmed_at = p_now, confirmed_by = p_staff, operation_id = v_op, amount = v_amount, points_cost = v_cost
     where id = v_voucher;
    update public.operations set voucher_id = v_voucher where id = v_op;
  end if;

  -- Boutique: points by level.
  if p_total > 0 then
    v_pts := floor(p_total * v_rate);
    if v_pts > 0 then
      insert into public.point_entries (member_id, created_at, points, source, expires_at, operation_id)
      values (p_member, p_now, v_pts, 'purchase', p_now + make_interval(months => app.setting('point_expiry_months')::int), v_op);
    end if;
    insert into public.level_progress_entries (member_id, created_at, amount, source, operation_id)
    values (p_member, p_now, p_total - case when p_apply_voucher then v_amount else 0 end, 'purchase', v_op);
  end if;

  insert into public.audit_log (at, staff_id, staff_name, action, member_id, operation_id, details)
  values (p_now, p_staff, s.name, 'operation', p_member, v_op,
          jsonb_build_object('coins', p_coins, 'boutique_total', p_total, 'voucher', p_apply_voucher, 'free_wash_used', p_use_free_wash));

  return jsonb_build_object('operation_id', v_op, 'coins', p_coins, 'points_added', v_pts, 'boutique_total', p_total,
    'voucher_applied', p_apply_voucher, 'voucher_amount', v_amount, 'voucher_points', v_cost,
    'free_wash_used', p_use_free_wash, 'free_washes_unlocked', v_unlocked,
    'state', app.member_state(p_member, p_now));
end $$;

-- Undo a till visit: everything it added or used goes back exactly as it was.
create function app.undo_operation(p_op uuid, p_staff uuid, p_now timestamptz default now()) returns jsonb
language plpgsql set search_path = '' as $$
declare o public.operations; s public.staff; v_latest uuid;
begin
  select * into o from public.operations where id = p_op;
  if not found then raise exception 'OP_NOT_FOUND'; end if;
  if o.undone_at is not null then raise exception 'ALREADY_UNDONE'; end if;
  select * into s from public.staff where id = p_staff and active;
  if not found then raise exception 'STAFF_NOT_FOUND'; end if;
  perform 1 from public.members where id = o.member_id for update;
  select id into v_latest from public.operations
   where member_id = o.member_id and undone_at is null order by seq desc limit 1;
  if v_latest <> p_op then raise exception 'NOT_LATEST'; end if;

  update public.paw_entries set free_wash_id = null
   where free_wash_id in (select id from public.free_washes where unlocked_operation_id = p_op);
  update public.free_washes set voided_at = p_now where unlocked_operation_id = p_op;
  update public.paw_entries set voided_at = p_now where operation_id = p_op;
  update public.free_washes set used_at = null, used_operation_id = null where used_operation_id = p_op;
  delete from public.point_allocations
   where spend_entry_id in (select id from public.point_entries where operation_id = p_op);
  update public.point_entries set voided_at = p_now where operation_id = p_op;
  update public.vouchers set confirmed_at = null, confirmed_by = null, operation_id = null,
         cancelled_at = case when requested_by = 'staff' then p_now end
   where operation_id = p_op;
  update public.level_progress_entries set voided_at = p_now where operation_id = p_op;
  update public.operations set undone_at = p_now, undone_by = p_staff, voucher_id = null where id = p_op;

  insert into public.audit_log (at, staff_id, staff_name, action, member_id, operation_id)
  values (p_now, p_staff, s.name, 'undo', o.member_id, p_op);
  return app.member_state(o.member_id, p_now);
end $$;

create function app.member_history(p_member uuid, p_now timestamptz default now()) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'at', at, 'paws', paws, 'points', points) order by at desc, ord desc), '[]'::jsonb)
  from (
    select * from (
      select 'paw_' || source as kind, earned_at as at, count(*)::int as paws, 0 as points, 1 as ord
        from public.paw_entries where member_id = p_member and voided_at is null
       group by source, earned_at, operation_id
      union all
      select 'paw_expired', expires_at, -count(*)::int, 0, 0
        from public.paw_entries
       where member_id = p_member and voided_at is null and free_wash_id is null and expires_at <= p_now
       group by expires_at
      union all
      select 'free_wash_unlocked', unlocked_at, 0, 0, 2 from public.free_washes
       where member_id = p_member and voided_at is null
      union all
      select 'free_wash_used', used_at, 0, 0, 3 from public.free_washes
       where member_id = p_member and voided_at is null and used_at is not null
      union all
      select 'free_wash_expired', expires_at, 0, 0, 0 from public.free_washes
       where member_id = p_member and voided_at is null and used_at is null and expires_at <= p_now
      union all
      select 'points_' || source, created_at, 0, points, 1 from public.point_entries
       where member_id = p_member and voided_at is null
      union all
      select 'points_expired', x.expires_at, 0, -x.remaining, 0 from (
        select l.expires_at, (l.points - coalesce((select sum(a.points) from public.point_allocations a
                 join public.point_entries s on s.id = a.spend_entry_id
                where a.lot_entry_id = l.id and s.voided_at is null), 0))::int as remaining
          from public.point_entries l
         where l.member_id = p_member and l.points > 0 and l.voided_at is null and l.expires_at <= p_now) x
       where x.remaining > 0
    ) u order by at desc, ord desc limit 100
  ) h
$$;

create function app.staff_auth(p_token text) returns public.staff
language plpgsql stable set search_path = '' as $$
declare s public.staff;
begin
  select st.* into s from public.staff_sessions ss join public.staff st on st.id = ss.staff_id
   where ss.token_hash = app.hash_token(coalesce(p_token, '')) and ss.ended_at is null and ss.expires_at > now() and st.active;
  if not found then raise exception 'SESSION_EXPIRED'; end if;
  return s;
end $$;

create function app.my_member_id() returns uuid
language sql stable set search_path = '' as $$
  select id from public.members where user_id = auth.uid()
$$;

create function app.customer_state(p_member uuid) returns jsonb
language sql stable set search_path = '' as $$
  select app.member_state(p_member) || jsonb_build_object('qr', (select qr_token from public.members where id = p_member))
$$;

-- ---------------------------------------------------------------- customer app (signed-in members only)
create function public.club_state() returns jsonb
language sql stable security definer set search_path = '' as $$
  select app.customer_state(app.my_member_id())
$$;

create function public.club_signup(p_name text, p_phone text, p_dog_name text, p_friend_code text,
  p_language text, p_privacy boolean, p_marketing boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); v_email text; v_id uuid; v_inviter uuid; v_no text; v_code text; v_base text; v_try int := 0;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  v_id := app.my_member_id();
  if v_id is not null then return app.customer_state(v_id); end if;
  if not coalesce(p_privacy, false) then raise exception 'PRIVACY_REQUIRED'; end if;
  p_name := btrim(coalesce(p_name, ''));
  p_dog_name := btrim(coalesce(p_dog_name, ''));
  if length(p_name) < 2 or length(p_name) > 80 then raise exception 'NAME_REQUIRED'; end if;
  if length(p_dog_name) < 1 or length(p_dog_name) > 40 then raise exception 'DOG_REQUIRED'; end if;
  select email into v_email from auth.users where id = v_uid;
  if nullif(btrim(coalesce(p_friend_code, '')), '') is not null then
    select id into v_inviter from public.members where friend_code = upper(btrim(p_friend_code));
    if v_inviter is null then raise exception 'FRIEND_CODE_UNKNOWN'; end if;
  end if;
  loop
    v_no := 'CD-' || (10000 + floor(random() * 90000))::int::text;
    exit when not exists (select 1 from public.members where member_no = v_no);
  end loop;
  v_base := upper(left(regexp_replace(p_dog_name, '[^A-Za-z]', '', 'g'), 5));
  if v_base = '' then v_base := 'CLUB'; end if;
  loop
    v_try := v_try + 1;
    v_code := v_base || case when v_try <= 20 then lpad(floor(random() * 100)::int::text, 2, '0')
                             else lpad(floor(random() * 10000)::int::text, 4, '0') end;
    exit when not exists (select 1 from public.members where friend_code = v_code);
  end loop;
  insert into public.members (user_id, member_no, qr_token, name, email, phone, phone_norm, language, friend_code,
                              invited_by, privacy_consent_at, marketing_consent_at)
  values (v_uid, v_no, 'CDC1-' || replace(gen_random_uuid()::text, '-', ''), p_name, v_email,
          nullif(btrim(coalesce(p_phone, '')), ''),
          nullif(right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10), ''),
          case when p_language = 'en' then 'en' else 'it' end, v_code, v_inviter, now(),
          case when coalesce(p_marketing, false) then now() end)
  returning id into v_id;
  insert into public.dogs (member_id, name) values (v_id, p_dog_name);
  return app.customer_state(v_id);
end $$;

create function public.club_set_language(p_language text) returns void
language sql security definer set search_path = '' as $$
  update public.members set language = case when p_language = 'en' then 'en' else 'it' end where user_id = auth.uid()
$$;

create function public.club_history() returns jsonb
language sql stable security definer set search_path = '' as $$
  select app.member_history(app.my_member_id())
$$;

-- The member taps "Use": the points come off only when staff confirm at the till.
create function public.club_voucher_request() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := app.my_member_id(); v_bal int;
begin
  if v_id is null then raise exception 'NOT_A_MEMBER'; end if;
  perform 1 from public.members where id = v_id for update;
  if not exists (select 1 from public.vouchers where member_id = v_id and confirmed_at is null and cancelled_at is null) then
    select coalesce(sum(remaining), 0) into v_bal from app.point_lots(v_id, now());
    if v_bal < app.setting('voucher_points') then raise exception 'VOUCHER_NO_POINTS'; end if;
    insert into public.vouchers (member_id, requested_by, amount, points_cost)
    values (v_id, 'member', app.setting('voucher_amount'), app.setting('voucher_points')::int);
  end if;
  return app.customer_state(v_id);
end $$;

create function public.club_voucher_cancel() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := app.my_member_id();
begin
  if v_id is null then raise exception 'NOT_A_MEMBER'; end if;
  update public.vouchers set cancelled_at = now()
   where member_id = v_id and confirmed_at is null and cancelled_at is null;
  return app.customer_state(v_id);
end $$;

-- ---------------------------------------------------------------- staff app (device code + PIN, then a shift token)
create function public.staff_check_device(p_device_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select device_code_hash = extensions.crypt(coalesce(p_device_code, ''), device_code_hash)
                     from public.staff_config where id = 1), false)
$$;

create function public.staff_login(p_device_code text, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.staff; v_token text; v_fail int; v_since timestamptz;
begin
  if not public.staff_check_device(p_device_code) then return jsonb_build_object('ok', false, 'error', 'BAD_DEVICE'); end if;
  v_since := greatest(now() - make_interval(mins => app.setting('staff_pin_lock_minutes')::int),
                      coalesce((select max(at) from public.staff_login_attempts where ok), '-infinity'));
  select count(*) into v_fail from public.staff_login_attempts where not ok and at > v_since;
  if v_fail >= app.setting('staff_pin_max_attempts') then return jsonb_build_object('ok', false, 'error', 'LOCKED'); end if;
  select * into s from public.staff
   where active and coalesce(p_pin, '') ~ '^\d{4}$' and pin_hash = extensions.crypt(p_pin, pin_hash) limit 1;
  if not found then
    insert into public.staff_login_attempts (ok) values (false);
    return jsonb_build_object('ok', false, 'error', 'BAD_PIN');
  end if;
  insert into public.staff_login_attempts (ok) values (true);
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.staff_sessions (staff_id, token_hash, expires_at)
  values (s.id, app.hash_token(v_token), now() + make_interval(hours => app.setting('staff_session_hours')::int));
  insert into public.audit_log (staff_id, staff_name, action) values (s.id, s.name, 'login');
  return jsonb_build_object('ok', true, 'token', v_token, 'staff_name', s.name, 'is_owner', s.is_owner);
end $$;

create function public.staff_logout(p_token text) returns void
language sql security definer set search_path = '' as $$
  update public.staff_sessions set ended_at = now() where token_hash = app.hash_token(coalesce(p_token, '')) and ended_at is null
$$;

create function public.staff_find_member(p_token text, p_qr text, p_phone text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token); v_id uuid; v_digits text;
begin
  if nullif(btrim(coalesce(p_qr, '')), '') is not null then
    select id into v_id from public.members where qr_token = btrim(p_qr);
  elsif upper(btrim(coalesce(p_phone, ''))) like 'CD-%' then
    select id into v_id from public.members where member_no = upper(btrim(p_phone));
  else
    v_digits := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10);
    if length(v_digits) >= 6 then
      select id into v_id from public.members where phone_norm = v_digits order by created_at desc limit 1;
    end if;
  end if;
  return app.member_state(v_id);
end $$;

create function public.staff_set_dog_size(p_token text, p_member uuid, p_size text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  if p_size not in ('small', 'medium', 'large') then raise exception 'BAD_SIZE'; end if;
  update public.dogs set size = p_size
   where id = (select id from public.dogs where member_id = p_member order by created_at limit 1);
  insert into public.audit_log (staff_id, staff_name, action, member_id, details)
  values (s.id, s.name, 'dog_size', p_member, jsonb_build_object('size', p_size));
  return app.member_state(p_member);
end $$;

create function public.staff_confirm(p_token text, p_member uuid, p_coins int, p_total numeric,
  p_apply_voucher boolean, p_use_free_wash boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  return app.confirm_operation(p_member, s.id, p_coins, p_total, p_apply_voucher, p_use_free_wash, now());
end $$;

create function public.staff_undo(p_token text, p_operation uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  return app.undo_operation(p_operation, s.id, now());
end $$;

create function public.staff_recent(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  return (
    select coalesce(jsonb_agg(to_jsonb(r) order by r.seq desc), '[]'::jsonb) from (
      select o.id, o.seq, o.created_at as at, o.member_id, m.name as member_name,
             (select name from public.dogs where id = o.dog_id) as dog_name,
             st.name as staff_name, o.coins, o.boutique_total,
             coalesce((select sum(points) from public.point_entries where operation_id = o.id and points > 0), 0) as points,
             exists (select 1 from public.point_entries where operation_id = o.id and source = 'voucher') as voucher,
             exists (select 1 from public.free_washes where used_operation_id = o.id) or o.free_wash_id is not null as free_wash,
             o.undone_at is not null as undone,
             o.undone_at is null and o.seq = (select max(seq) from public.operations
                                               where member_id = o.member_id and undone_at is null) as can_undo
        from public.operations o
        join public.members m on m.id = o.member_id
        join public.staff st on st.id = o.staff_id
       order by o.seq desc limit 10
    ) r
  );
end $$;

-- ---------------------------------------------------------------- who may call what
do $$
declare f text;
begin
  foreach f in array array[
    'public.club_state()', 'public.club_signup(text,text,text,text,text,boolean,boolean)', 'public.club_set_language(text)',
    'public.club_history()', 'public.club_voucher_request()', 'public.club_voucher_cancel()']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array[
    'public.staff_check_device(text)', 'public.staff_login(text,text)', 'public.staff_logout(text)',
    'public.staff_find_member(text,text,text)', 'public.staff_set_dog_size(text,uuid,text)',
    'public.staff_confirm(text,uuid,integer,numeric,boolean,boolean)', 'public.staff_undo(text,uuid)', 'public.staff_recent(text)']
  loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;
revoke all on schema app from public, anon, authenticated;
