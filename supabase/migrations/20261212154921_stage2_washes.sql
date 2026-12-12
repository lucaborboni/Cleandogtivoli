-- Clean Dog Club · Stage 2 (washes): bookings with opening hours and one tub, wash packages.
-- Shop time is Europe/Rome. A slot holds one booking or one block: the database enforces it.

insert into public.settings (key, value, label) values
  ('slot_minutes', 30, 'Durata di un orario di lavaggio (minuti)'),
  ('booking_lead_minutes', 30, 'Anticipo minimo per prenotare (minuti)'),
  ('booking_cancel_minutes', 60, 'Annullamento fino a (minuti prima)'),
  ('booking_days_ahead', 14, 'Giorni prenotabili in anticipo');

-- ---------------------------------------------------------------- opening hours (1 = Monday ... 7 = Sunday)
create table public.opening_hours (
  weekday int not null check (weekday between 1 and 7),
  half text not null check (half in ('am','pm')),
  opens time not null,
  closes time not null,
  primary key (weekday, half)
);
insert into public.opening_hours (weekday, half, opens, closes)
select w, h.half, h.opens, h.closes
  from unnest(array[1,2,4,5,6]) w, (values ('am', time '09:00', time '13:00'), ('pm', time '15:00', time '19:30')) h(half, opens, closes);
insert into public.opening_hours (weekday, half, opens, closes) values
  (7, 'am', '09:30', '12:30'), (7, 'pm', '15:00', '19:00');

-- ---------------------------------------------------------------- wash packages
create table public.package_types (
  type text primary key,
  name text not null,
  washes int,            -- null = unlimited
  valid_months int,      -- null = no expiry
  price_small numeric not null,
  price_medium numeric not null,
  price_large numeric not null,
  sort int not null default 0,
  active boolean not null default true
);
insert into public.package_types (type, name, washes, valid_months, price_small, price_medium, price_large, sort) values
  ('smart', 'Smart', 4, null, 48, 64, 80, 1),
  ('dinamico', 'Dinamico', 9, null, 99, 126, 162, 2),
  ('illimitato', 'Illimitato', null, 12, 108, 144, 180, 3);

create table public.packages (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  dog_id uuid references public.dogs(id) on delete set null,
  size text check (size in ('small','medium','large')),
  type text not null references public.package_types(type),
  requested_at timestamptz not null,
  requested_by text not null check (requested_by in ('member','staff')),
  price_paid numeric,
  washes_total int,
  activated_at timestamptz,
  activated_by uuid references public.staff(id),
  activation_operation_id uuid references public.operations(id) on delete set null,
  expires_at timestamptz,
  cancelled_at timestamptz,
  cancelled_operation_id uuid references public.operations(id) on delete set null
);
create index packages_member_idx on public.packages (member_id);

-- Washes left are never stored: total minus the uses below.
create table public.package_uses (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references public.packages(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  operation_id uuid references public.operations(id) on delete cascade,
  used_at timestamptz not null,
  voided_at timestamptz
);
create index package_uses_package_idx on public.package_uses (package_id);

alter table public.operations
  add column package_id uuid references public.packages(id) on delete set null,
  add column package_washes int not null default 0,
  add column package_activated boolean not null default false;

-- ---------------------------------------------------------------- bookings and blocked slots
create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('booking','block')),
  member_id uuid references public.members(id) on delete cascade,
  dog_id uuid references public.dogs(id) on delete set null,
  slot_date date not null,
  slot_time time not null,
  status text not null check (status in ('booked','arrived','cancelled','no_show','blocked','reopened')),
  reason text check (reason in ('walk_in','phone','closed','wash','extend')),
  staff_id uuid references public.staff(id),
  operation_id uuid references public.operations(id) on delete set null,
  arrived_operation_id uuid references public.operations(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
-- One tub: at most one live booking or block per slot.
create unique index bookings_slot_live_idx on public.bookings (slot_date, slot_time) where status in ('booked','arrived','blocked');
create index bookings_member_idx on public.bookings (member_id);
create index bookings_created_idx on public.bookings (created_at);

do $$
declare t text;
begin
  foreach t in array array['opening_hours','package_types','packages','package_uses','bookings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- helpers
create function app.local_time(p_now timestamptz) returns timestamp
language sql immutable set search_path = '' as $$ select p_now at time zone 'Europe/Rome' $$;

create function app.short_name(p_name text) returns text
language sql immutable set search_path = '' as $$
  select case when array_length(parts, 1) > 1 then parts[1] || ' ' || left(parts[array_length(parts, 1)], 1) || '.' else coalesce(parts[1], '') end
    from (select string_to_array(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), ' ') as parts) x
$$;

-- The bookable slots of a day, from the opening hours. The last slot ends at closing time.
create function app.day_slots(p_date date) returns table (slot_time time, half text)
language sql stable set search_path = '' as $$
  select g::time, h.half
    from public.opening_hours h,
         lateral generate_series(p_date + h.opens,
                                 p_date + h.closes - make_interval(mins => app.setting('slot_minutes')::int),
                                 make_interval(mins => app.setting('slot_minutes')::int)) g
   where h.weekday = extract(isodow from p_date)::int
   order by 1
$$;

-- The member's package in use: activated, not expired, with washes left.
create function app.active_package(p_member uuid, p_now timestamptz) returns public.packages
language sql stable set search_path = '' as $$
  select p.* from public.packages p
   where p.member_id = p_member and p.activated_at is not null and p.cancelled_at is null
     and (p.expires_at is null or p.expires_at > p_now)
     and (p.washes_total is null or p.washes_total >
          (select count(*) from public.package_uses u where u.package_id = p.id and u.voided_at is null))
   order by p.activated_at desc limit 1
$$;

create function app.package_state(p_member uuid, p_now timestamptz) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  ap public.packages; d public.dogs; v_used int := 0; v_req jsonb; v_types jsonb;
  v_notice interval := make_interval(days => app.setting('expiry_notice_days')::int);
begin
  select * into d from public.dogs where member_id = p_member order by created_at limit 1;
  ap := app.active_package(p_member, p_now);
  if ap.id is not null then
    select count(*) into v_used from public.package_uses where package_id = ap.id and voided_at is null;
  end if;
  select jsonb_build_object('id', p.id, 'type', p.type, 'name', t.name, 'requested_at', p.requested_at, 'requested_by', p.requested_by)
    into v_req
    from public.packages p join public.package_types t on t.type = p.type
   where p.member_id = p_member and p.activated_at is null and p.cancelled_at is null
   order by p.requested_at desc limit 1;
  select coalesce(jsonb_agg(jsonb_build_object('type', type, 'name', name, 'washes', washes, 'valid_months', valid_months,
           'price_small', price_small, 'price_medium', price_medium, 'price_large', price_large,
           'price', case d.size when 'small' then price_small when 'medium' then price_medium when 'large' then price_large end)
           order by sort), '[]'::jsonb)
    into v_types from public.package_types where active;
  return jsonb_build_object(
    'active', case when ap.id is not null then jsonb_build_object('id', ap.id, 'type', ap.type,
        'name', (select name from public.package_types where type = ap.type),
        'washes_total', ap.washes_total, 'washes_used', v_used, 'washes_left', ap.washes_total - v_used,
        'activated_at', ap.activated_at, 'expires_at', ap.expires_at,
        'expiring_soon', ap.expires_at is not null and ap.expires_at <= p_now + v_notice) end,
    'request', v_req,
    'types', v_types);
end $$;

-- The member's next booking, if any.
create function app.booking_state(p_member uuid, p_now timestamptz) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', b.id, 'date', b.slot_date, 'time', to_char(b.slot_time, 'HH24:MI'), 'status', b.status,
           'can_cancel', b.status = 'booked'
              and b.slot_date + b.slot_time - make_interval(mins => app.setting('booking_cancel_minutes')::int) >= app.local_time(p_now))
    from public.bookings b
   where b.member_id = p_member and b.kind = 'booking' and b.status in ('booked', 'arrived')
     and b.slot_date + b.slot_time + make_interval(mins => app.setting('slot_minutes')::int) > app.local_time(p_now)
   order by b.slot_date, b.slot_time limit 1
$$;

-- Everything the apps show about a member: stage 1 state plus package and booking.
alter function app.member_state(uuid, timestamptz) rename to member_state_core;
create function app.member_state(p_member uuid, p_now timestamptz default now()) returns jsonb
language plpgsql stable set search_path = '' as $$
declare v jsonb := app.member_state_core(p_member, p_now);
begin
  if v is null then return null; end if;
  return v || jsonb_build_object(
    'package', app.package_state(p_member, p_now),
    'booking', app.booking_state(p_member, p_now),
    'last_wash_at', (select max(created_at) from public.operations
                      where member_id = p_member and undone_at is null
                        and (coins > 0 or free_wash_id is not null or package_washes > 0)));
end $$;

-- ---------------------------------------------------------------- booking rules
create function app.book_slot(p_member uuid, p_date date, p_time time, p_now timestamptz default now()) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_local timestamp := app.local_time(p_now);
  v_start timestamp := p_date + p_time;
  v_len interval := make_interval(mins => app.setting('slot_minutes')::int);
  v_id uuid; v_dog uuid;
begin
  perform 1 from public.members where id = p_member for update;
  if not found then raise exception 'MEMBER_NOT_FOUND'; end if;
  if p_date is null or p_time is null then raise exception 'SLOT_CLOSED'; end if;
  if p_date > v_local::date + app.setting('booking_days_ahead')::int
     or not exists (select 1 from app.day_slots(p_date) s where s.slot_time = p_time) then
    raise exception 'SLOT_CLOSED';
  end if;
  if v_start < v_local + make_interval(mins => app.setting('booking_lead_minutes')::int) then raise exception 'SLOT_TOO_SOON'; end if;
  if exists (select 1 from public.bookings where member_id = p_member and kind = 'booking' and status = 'booked'
                and slot_date + slot_time + v_len > v_local) then
    raise exception 'ALREADY_BOOKED';
  end if;
  select id into v_dog from public.dogs where member_id = p_member order by created_at limit 1;
  begin
    insert into public.bookings (kind, member_id, dog_id, slot_date, slot_time, status, created_at)
    values ('booking', p_member, v_dog, p_date, p_time, 'booked', p_now) returning id into v_id;
  exception when unique_violation then
    raise exception 'SLOT_TAKEN';
  end;
  return v_id;
end $$;

create function app.cancel_booking(p_member uuid, p_booking uuid, p_now timestamptz default now()) returns void
language plpgsql set search_path = '' as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = p_booking and member_id = p_member and kind = 'booking' for update;
  if not found or b.status <> 'booked' then raise exception 'BOOKING_NOT_FOUND'; end if;
  if b.slot_date + b.slot_time - make_interval(mins => app.setting('booking_cancel_minutes')::int) < app.local_time(p_now) then
    raise exception 'TOO_LATE_TO_CANCEL';
  end if;
  update public.bookings set status = 'cancelled', updated_at = p_now where id = p_booking;
end $$;

-- ---------------------------------------------------------------- the till visit, now with packages and the tub
drop function public.staff_confirm(text, uuid, integer, numeric, boolean, boolean);
drop function app.confirm_operation(uuid, uuid, integer, numeric, boolean, boolean, timestamptz);

create function app.confirm_operation(p_member uuid, p_staff uuid, p_coins int, p_total numeric,
  p_apply_voucher boolean, p_use_free_wash boolean, p_now timestamptz default now(),
  p_package_type text default null, p_package_washes int default 0) returns jsonb
language plpgsql set search_path = '' as $$
declare
  m public.members; d public.dogs; s public.staff; pt public.package_types; ap public.packages;
  v_op uuid := gen_random_uuid();
  v_need int := app.setting('paws_for_free_wash')::int;
  v_cost int := app.setting('voucher_points')::int;
  v_amount numeric := app.setting('voucher_amount');
  v_min numeric := app.setting('voucher_min_spend');
  v_len int := app.setting('slot_minutes')::int;
  v_rate numeric; v_price numeric := 0; v_pts int := 0; v_bal int;
  v_voucher uuid; v_fw uuid; v_spend uuid; v_left int; v_take int; v_unlocked int := 0; v_new_fw uuid;
  v_pkg uuid; v_pkg_price numeric; v_pkg_name text; v_used int;
  v_local timestamp; v_slot time; v_bk uuid; v_blocked boolean := false; v_arrived boolean := false;
  lot record;
begin
  p_coins := coalesce(p_coins, 0);
  p_total := round(coalesce(p_total, 0), 2);
  p_apply_voucher := coalesce(p_apply_voucher, false);
  p_use_free_wash := coalesce(p_use_free_wash, false);
  p_package_type := nullif(btrim(coalesce(p_package_type, '')), '');
  p_package_washes := coalesce(p_package_washes, 0);
  select * into m from public.members where id = p_member for update;
  if not found then raise exception 'MEMBER_NOT_FOUND'; end if;
  select * into s from public.staff where id = p_staff and active;
  if not found then raise exception 'STAFF_NOT_FOUND'; end if;
  if p_coins < 0 or p_coins > app.setting('max_coins_per_visit') then raise exception 'BAD_COINS'; end if;
  if p_package_washes < 0 or p_package_washes > app.setting('max_coins_per_visit') then raise exception 'BAD_COINS'; end if;
  if p_total < 0 or p_total > 5000 then raise exception 'BAD_TOTAL'; end if;
  if p_coins = 0 and p_total = 0 and not p_use_free_wash and p_package_type is null and p_package_washes = 0 then
    raise exception 'NOTHING_TO_SAVE';
  end if;
  select * into d from public.dogs where member_id = p_member order by created_at limit 1;
  if (p_coins > 0 or p_use_free_wash or p_package_type is not null or p_package_washes > 0) and d.size is null then
    raise exception 'DOG_SIZE_REQUIRED';
  end if;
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

  -- Package paid at the till: one at a time, for this dog at its size. It counts towards the level, earns no paws.
  if p_package_type is not null then
    select * into pt from public.package_types where type = p_package_type and active;
    if not found then raise exception 'BAD_PACKAGE'; end if;
    ap := app.active_package(p_member, p_now);
    if ap.id is not null then raise exception 'PACKAGE_ACTIVE'; end if;
    select id into v_pkg from public.packages
     where member_id = p_member and activated_at is null and cancelled_at is null and type = p_package_type
     order by requested_at limit 1;
    update public.packages set cancelled_at = p_now, cancelled_operation_id = v_op
     where member_id = p_member and activated_at is null and cancelled_at is null and id is distinct from v_pkg;
    if v_pkg is null then
      insert into public.packages (member_id, type, requested_at, requested_by)
      values (p_member, p_package_type, p_now, 'staff') returning id into v_pkg;
    end if;
    v_pkg_price := case d.size when 'small' then pt.price_small when 'medium' then pt.price_medium else pt.price_large end;
    v_pkg_name := pt.name;
    update public.packages
       set dog_id = d.id, size = d.size, price_paid = v_pkg_price, washes_total = pt.washes,
           activated_at = p_now, activated_by = p_staff, activation_operation_id = v_op,
           expires_at = case when pt.valid_months is not null then p_now + make_interval(months => pt.valid_months) end
     where id = v_pkg;
    insert into public.level_progress_entries (member_id, created_at, amount, source, operation_id)
    values (p_member, p_now, v_pkg_price, 'wash', v_op);
    update public.operations set package_id = v_pkg, package_activated = true where id = v_op;
  end if;

  -- Washes taken from the package: counted down, no paws.
  if p_package_washes > 0 then
    ap := app.active_package(p_member, p_now);
    if ap.id is null then raise exception 'NO_PACKAGE'; end if;
    select count(*) into v_used from public.package_uses where package_id = ap.id and voided_at is null;
    if ap.washes_total is not null and ap.washes_total - v_used < p_package_washes then raise exception 'PACKAGE_NOT_ENOUGH'; end if;
    insert into public.package_uses (package_id, member_id, operation_id, used_at)
    select ap.id, p_member, v_op, p_now from generate_series(1, p_package_washes);
    update public.operations set package_id = ap.id, package_washes = p_package_washes where id = v_op;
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

  -- The tub: a wash now means the current slot is busy. A member with a booking is marked as arrived;
  -- a walk-in blocks the slot so nobody books it from the app.
  if p_coins > 0 or p_use_free_wash or p_package_washes > 0 then
    v_local := app.local_time(p_now);
    v_slot := (date_trunc('hour', v_local)
               + floor(extract(minute from v_local) / v_len) * make_interval(mins => v_len))::time;
    select id into v_bk from public.bookings
     where member_id = p_member and kind = 'booking' and status = 'booked' and slot_date = v_local::date
       and slot_date + slot_time between v_local::date + v_slot - interval '30 minutes' and v_local::date + v_slot + interval '60 minutes'
     order by slot_time limit 1;
    if v_bk is not null then
      update public.bookings set status = 'arrived', arrived_operation_id = v_op, updated_at = p_now where id = v_bk;
      v_arrived := true;
    elsif exists (select 1 from app.day_slots(v_local::date) x where x.slot_time = v_slot)
      and not exists (select 1 from public.bookings
                       where member_id = p_member and kind = 'booking' and status = 'arrived' and slot_date = v_local::date
                         and slot_date + slot_time between v_local::date + v_slot - interval '60 minutes' and v_local::date + v_slot) then
      begin
        insert into public.bookings (kind, member_id, dog_id, slot_date, slot_time, status, reason, staff_id, operation_id, created_at)
        values ('block', p_member, d.id, v_local::date, v_slot, 'blocked', 'wash', p_staff, v_op, p_now);
        v_blocked := true;
      exception when unique_violation then
        null;  -- the slot is already taken or blocked: nothing to add
      end;
    end if;
  end if;

  insert into public.audit_log (at, staff_id, staff_name, action, member_id, operation_id, details)
  values (p_now, p_staff, s.name, 'operation', p_member, v_op,
          jsonb_build_object('coins', p_coins, 'boutique_total', p_total, 'voucher', p_apply_voucher, 'free_wash_used', p_use_free_wash,
                             'package_activated', p_package_type, 'package_washes', p_package_washes));

  return jsonb_build_object('operation_id', v_op, 'coins', p_coins, 'points_added', v_pts, 'boutique_total', p_total,
    'voucher_applied', p_apply_voucher, 'voucher_amount', v_amount, 'voucher_points', v_cost,
    'free_wash_used', p_use_free_wash, 'free_washes_unlocked', v_unlocked,
    'package_activated', v_pkg_name, 'package_price', v_pkg_price, 'package_washes', p_package_washes,
    'slot_blocked', v_blocked, 'booking_arrived', v_arrived,
    'state', app.member_state(p_member, p_now));
end $$;

create or replace function app.undo_operation(p_op uuid, p_staff uuid, p_now timestamptz default now()) returns jsonb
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

  -- Package washes go back; a package activated in this visit returns to a request (or disappears if staff started it).
  update public.package_uses set voided_at = p_now where operation_id = p_op and voided_at is null;
  update public.packages set cancelled_at = null, cancelled_operation_id = null where cancelled_operation_id = p_op;
  update public.packages
     set activated_at = null, activated_by = null, activation_operation_id = null, price_paid = null,
         washes_total = null, expires_at = null, dog_id = null, size = null,
         cancelled_at = case when requested_by = 'staff' then p_now end
   where activation_operation_id = p_op;
  -- The tub: the slot blocked by this visit reopens; a booking marked as arrived goes back to booked.
  update public.bookings set status = 'reopened', updated_at = p_now
   where operation_id = p_op and kind = 'block' and status = 'blocked';
  update public.bookings set status = 'booked', arrived_operation_id = null, updated_at = p_now
   where arrived_operation_id = p_op and status = 'arrived';

  update public.operations set undone_at = p_now, undone_by = p_staff, voucher_id = null where id = p_op;

  insert into public.audit_log (at, staff_id, staff_name, action, member_id, operation_id)
  values (p_now, p_staff, s.name, 'undo', o.member_id, p_op);
  return app.member_state(o.member_id, p_now);
end $$;

-- Activity history: stage 1 entries plus package events.
alter function app.member_history(uuid, timestamptz) rename to member_history_core;
create function app.member_history(p_member uuid, p_now timestamptz default now()) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(e order by (e->>'at')::timestamptz desc), '[]'::jsonb)
    from (
      select e from jsonb_array_elements(app.member_history_core(p_member, p_now)) e
      union all
      select jsonb_build_object('kind', 'package_activated', 'at', p.activated_at, 'paws', 0, 'points', 0, 'name', t.name)
        from public.packages p join public.package_types t on t.type = p.type
       where p.member_id = p_member and p.activated_at is not null and p.cancelled_at is null
      union all
      select jsonb_build_object('kind', 'package_wash', 'at', u.used_at, 'paws', 0, 'points', 0, 'n', count(*))
        from public.package_uses u
       where u.member_id = p_member and u.voided_at is null
       group by u.used_at, u.operation_id
    ) x
$$;

-- ---------------------------------------------------------------- customer app
create function public.club_booking_days() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_member uuid := app.my_member_id();
  v_local timestamp := app.local_time(now());
  v_lead interval := make_interval(mins => app.setting('booking_lead_minutes')::int);
  v_days jsonb;
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  select coalesce(jsonb_agg(x.day order by x.dt), '[]'::jsonb) into v_days from (
    select g::date as dt,
           jsonb_build_object('date', g::date, 'slots',
             (select jsonb_agg(jsonb_build_object('t', to_char(s.slot_time, 'HH24:MI'), 'half', s.half,
                       'free', (g::date + s.slot_time >= v_local + v_lead)
                               and not exists (select 1 from public.bookings b
                                                where b.slot_date = g::date and b.slot_time = s.slot_time
                                                  and b.status in ('booked', 'arrived', 'blocked')))
                     order by s.slot_time)
                from app.day_slots(g::date) s)) as day
      from generate_series(v_local::date::timestamp, (v_local::date + app.setting('booking_days_ahead')::int)::timestamp, interval '1 day') g
     where exists (select 1 from app.day_slots(g::date))
  ) x;
  return jsonb_build_object('days', v_days, 'mine', app.booking_state(v_member, now()),
    'cancel_minutes', app.setting('booking_cancel_minutes'));
end $$;

create function public.club_book(p_date date, p_time text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_member uuid := app.my_member_id();
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  perform app.book_slot(v_member, p_date, p_time::time, now());
  return public.club_booking_days();
end $$;

create function public.club_cancel_booking(p_booking uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_member uuid := app.my_member_id();
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  perform app.cancel_booking(v_member, p_booking, now());
  return public.club_booking_days();
end $$;

-- "I want it": a request only. The package starts when staff take payment at the till.
create function public.club_package_request(p_type text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_member uuid := app.my_member_id(); ap public.packages;
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  perform 1 from public.members where id = v_member for update;
  if not exists (select 1 from public.package_types where type = p_type and active) then raise exception 'BAD_PACKAGE'; end if;
  ap := app.active_package(v_member, now());
  if ap.id is not null then raise exception 'PACKAGE_ACTIVE'; end if;
  update public.packages set cancelled_at = now()
   where member_id = v_member and activated_at is null and cancelled_at is null;
  insert into public.packages (member_id, type, requested_at, requested_by) values (v_member, p_type, now(), 'member');
  return app.customer_state(v_member);
end $$;

create function public.club_package_cancel() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_member uuid := app.my_member_id();
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  update public.packages set cancelled_at = now()
   where member_id = v_member and activated_at is null and cancelled_at is null;
  return app.customer_state(v_member);
end $$;

-- ---------------------------------------------------------------- staff app
create function public.staff_confirm(p_token text, p_member uuid, p_coins int, p_total numeric,
  p_apply_voucher boolean, p_use_free_wash boolean, p_package_type text default null, p_package_washes int default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  return app.confirm_operation(p_member, s.id, p_coins, p_total, p_apply_voucher, p_use_free_wash, now(), p_package_type, p_package_washes);
end $$;

create or replace function public.staff_recent(p_token text) returns jsonb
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
             o.package_washes, o.package_activated,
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

-- The day's slots as staff see them.
create function app.agenda(p_date date, p_now timestamptz default now()) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'date', p_date,
    'is_today', p_date = app.local_time(p_now)::date,
    'slots', coalesce((
      select jsonb_agg(jsonb_build_object(
               'time', to_char(s.slot_time, 'HH24:MI'), 'half', s.half,
               'state', case when b.id is null then 'free' when b.kind = 'block' then 'blocked' else b.status end,
               'id', b.id, 'member_id', b.member_id, 'reason', b.reason,
               'who', case when b.member_id is not null then app.short_name(m.name) || coalesce(' e ' || dg.name, '') end,
               'package', case when b.kind = 'booking' then (select t.name from public.package_types t
                                                               where t.type = (app.active_package(b.member_id, p_now)).type) end,
               'can_extend', b.kind = 'booking' and b.status = 'arrived'
                  and exists (select 1 from app.day_slots(p_date) n
                               where n.slot_time = s.slot_time + make_interval(mins => app.setting('slot_minutes')::int))
                  and not exists (select 1 from public.bookings n
                                   where n.slot_date = p_date and n.status in ('booked', 'arrived', 'blocked')
                                     and n.slot_time = s.slot_time + make_interval(mins => app.setting('slot_minutes')::int)))
             order by s.slot_time)
        from app.day_slots(p_date) s
        left join public.bookings b on b.slot_date = p_date and b.slot_time = s.slot_time and b.status in ('booked', 'arrived', 'blocked')
        left join public.members m on m.id = b.member_id
        left join public.dogs dg on dg.id = b.dog_id), '[]'::jsonb))
$$;

create function public.staff_agenda(p_token text, p_date date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  return app.agenda(coalesce(p_date, app.local_time(now())::date), now());
end $$;

-- Block one free slot (walk-in, phone booking, closed).
create function public.staff_block(p_token text, p_date date, p_time text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  if p_reason not in ('walk_in', 'phone', 'closed') then raise exception 'BAD_REASON'; end if;
  if not exists (select 1 from app.day_slots(p_date) x where x.slot_time = p_time::time) then raise exception 'SLOT_CLOSED'; end if;
  begin
    insert into public.bookings (kind, slot_date, slot_time, status, reason, staff_id)
    values ('block', p_date, p_time::time, 'blocked', p_reason, s.id);
  exception when unique_violation then
    raise exception 'SLOT_TAKEN';
  end;
  return app.agenda(p_date, now());
end $$;

create function public.staff_unblock(p_token text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token); b public.bookings;
begin
  update public.bookings set status = 'reopened', updated_at = now(), staff_id = s.id
   where id = p_id and kind = 'block' and status = 'blocked' returning * into b;
  if not found then raise exception 'BOOKING_NOT_FOUND'; end if;
  return app.agenda(b.slot_date, now());
end $$;

-- Block every free slot of a morning or afternoon, or reopen the ones closed this way.
create function public.staff_block_half(p_token text, p_date date, p_half text, p_block boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  if p_half not in ('am', 'pm') then raise exception 'BAD_HALF'; end if;
  if p_block then
    insert into public.bookings (kind, slot_date, slot_time, status, reason, staff_id)
    select 'block', p_date, x.slot_time, 'blocked', 'closed', s.id
      from app.day_slots(p_date) x
     where x.half = p_half
       and not exists (select 1 from public.bookings b
                        where b.slot_date = p_date and b.slot_time = x.slot_time and b.status in ('booked', 'arrived', 'blocked'));
  else
    update public.bookings b set status = 'reopened', updated_at = now(), staff_id = s.id
     where b.slot_date = p_date and b.kind = 'block' and b.status = 'blocked' and b.reason = 'closed'
       and b.slot_time in (select x.slot_time from app.day_slots(p_date) x where x.half = p_half);
  end if;
  return app.agenda(p_date, now());
end $$;

create function public.staff_arrived(p_token text, p_id uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token); b public.bookings;
begin
  update public.bookings set status = case when p_on then 'arrived' else 'booked' end, updated_at = now(), staff_id = s.id
   where id = p_id and kind = 'booking' and status in ('booked', 'arrived') returning * into b;
  if not found then raise exception 'BOOKING_NOT_FOUND'; end if;
  return app.agenda(b.slot_date, now());
end $$;

-- A wash is running long: occupy the next slot too.
create function public.staff_extend(p_token text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token); b public.bookings; v_next time;
begin
  select * into b from public.bookings where id = p_id and status in ('booked', 'arrived', 'blocked');
  if not found then raise exception 'BOOKING_NOT_FOUND'; end if;
  v_next := b.slot_time + make_interval(mins => app.setting('slot_minutes')::int);
  if not exists (select 1 from app.day_slots(b.slot_date) x where x.slot_time = v_next) then raise exception 'SLOT_CLOSED'; end if;
  begin
    insert into public.bookings (kind, member_id, dog_id, slot_date, slot_time, status, reason, staff_id)
    values ('block', b.member_id, b.dog_id, b.slot_date, v_next, 'blocked', 'extend', s.id);
  exception when unique_violation then
    raise exception 'SLOT_TAKEN';
  end;
  return app.agenda(b.slot_date, now());
end $$;

-- New bookings since the staff app last looked: used for the alert.
create function public.staff_pulse(p_token text, p_since timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  return jsonb_build_object(
    'now', now(),
    'bookings', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'date', b.slot_date, 'time', to_char(b.slot_time, 'HH24:MI'),
                          'who', app.short_name(m.name) || coalesce(' e ' || dg.name, ''), 'created_at', b.created_at)
                        order by b.created_at), '[]'::jsonb)
                   from public.bookings b
                   join public.members m on m.id = b.member_id
                   left join public.dogs dg on dg.id = b.dog_id
                  where b.kind = 'booking' and b.status = 'booked'
                    and b.created_at > coalesce(p_since, now() - interval '1 minute')));
end $$;

-- ---------------------------------------------------------------- who may call what
do $$
declare f text;
begin
  foreach f in array array[
    'public.club_booking_days()', 'public.club_book(date,text)', 'public.club_cancel_booking(uuid)',
    'public.club_package_request(text)', 'public.club_package_cancel()']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array[
    'public.staff_confirm(text,uuid,integer,numeric,boolean,boolean,text,integer)', 'public.staff_recent(text)',
    'public.staff_agenda(text,date)', 'public.staff_block(text,date,text,text)', 'public.staff_unblock(text,uuid)',
    'public.staff_block_half(text,date,text,boolean)', 'public.staff_arrived(text,uuid,boolean)',
    'public.staff_extend(text,uuid)', 'public.staff_pulse(text,timestamptz)']
  loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;
revoke all on schema app from public, anon, authenticated;
notify pgrst, 'reload schema';
