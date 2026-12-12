-- Clean Dog Club · stage 3: shop.
-- Product list (from the owner's file), product photos, basket orders, food timer.
-- Same conventions as stages 1 and 2: tables are closed (RLS on, no policies); the apps go through functions only.

insert into public.settings (key, value, label) values
  ('order_max_qty', 20, 'Quantità massima per prodotto in un ordine'),
  ('order_max_open', 3, 'Ordini aperti allo stesso tempo per socio'),
  ('food_default_weeks', 6, 'Settimane di durata di un sacco quando non si può stimare')
on conflict (key) do nothing;

-- ------------------------------------------------------------------ tables
create table public.products (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,                 -- the product code when there is one, else name and format
  code text,
  name text not null,
  brand text,
  category text not null check (category in ('Cibo', 'Snack', 'Accessori', 'Cura')),
  format text,
  price numeric(8,2) not null check (price >= 0),
  ambassador_price numeric(8,2) check (ambassador_price >= 0),
  available boolean not null default true,
  bag_kg numeric(6,2),
  daily_ration_g numeric(7,1),
  description text,
  photo_file text,
  active boolean not null default true,     -- false when the product is no longer in the uploaded file
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.product_photos (
  file_key text primary key,                -- file name without extension, lower case
  path text not null,
  updated_at timestamptz not null default now()
);

create table public.product_imports (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  staff_id uuid references public.staff(id),
  staff_name text not null,
  products int not null, added int not null, price_changes int not null, hidden int not null, errors int not null
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_no int generated always as identity,
  member_id uuid not null references public.members(id) on delete cascade,
  pickup text not null check (pickup in ('today', 'tomorrow', 'next_wash')),
  pickup_on date,
  status text not null default 'sent' check (status in ('sent', 'ready', 'collected', 'cancelled')),
  total numeric(9,2) not null,
  created_at timestamptz not null default now(),
  ready_at timestamptz, ready_by uuid references public.staff(id),
  collected_at timestamptz,
  cancelled_at timestamptz, cancelled_by text check (cancelled_by in ('member', 'staff'))
);
create index orders_open_idx on public.orders (status, created_at) where status in ('sent', 'ready');
create index orders_member_idx on public.orders (member_id, created_at desc);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  name text not null,
  detail text,
  qty int not null check (qty > 0),
  unit_price numeric(8,2) not null
);
create index order_items_order_idx on public.order_items (order_id);

create table public.food_timers (
  dog_id uuid primary key references public.dogs(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  opened_on date not null,
  weeks numeric(4,1) not null check (weeks between 1 and 30),
  updated_at timestamptz not null default now()
);

alter table public.products enable row level security;
alter table public.product_photos enable row level security;
alter table public.product_imports enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.food_timers enable row level security;
revoke all on public.products, public.product_photos, public.product_imports, public.orders, public.order_items, public.food_timers from anon, authenticated;

-- Product photos live in a public storage bucket: anyone can read a photo by its address, only the staff upload function can write.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('products', 'products', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- ------------------------------------------------------------------ reading the product file
create function app.norm_key(p text) returns text language sql immutable set search_path = '' as $$
  select lower(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')))
$$;

create function app.file_key(p text) returns text language sql immutable set search_path = '' as $$
  select lower(btrim(regexp_replace(coalesce(p, ''), '\.[A-Za-z0-9]{2,5}$', '')))
$$;

-- "12,50", "€ 12.50", "1.234,50" -> number; null when it is empty or not a number.
create function app.to_num(p text) returns numeric language plpgsql immutable set search_path = '' as $$
declare s text := regexp_replace(coalesce(p, ''), '[€\s]', '', 'g');
begin
  if s = '' then return null; end if;
  if s ~ ',' and s ~ '\.' then s := replace(s, '.', ''); end if;
  s := replace(s, ',', '.');
  if s !~ '^\d{1,7}(\.\d+)?$' then return null; end if;
  return s::numeric;
end $$;

-- Checks every row of the file. Returns the good rows and, for the others, the row number and what is wrong.
create function app.read_product_rows(p_rows jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  r jsonb; v_valid jsonb := '[]'::jsonb; v_err jsonb := '[]'::jsonb; v_seen text[] := '{}';
  v_row int; v_msg text; v_key text; v_n int := 0;
  v_code text; v_name text; v_brand text; v_cat_raw text; v_cat text; v_format text;
  v_price_raw text; v_price numeric; v_amb_raw text; v_amb numeric; v_av_raw text; v_av boolean;
  v_bag_raw text; v_bag numeric; v_rat_raw text; v_rat numeric;
begin
  if jsonb_typeof(coalesce(p_rows, '[]'::jsonb)) <> 'array' then raise exception 'BAD_FILE'; end if;
  if jsonb_array_length(coalesce(p_rows, '[]'::jsonb)) > 5000 then raise exception 'FILE_TOO_LONG'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_n := v_n + 1;
    v_row := coalesce(nullif(r->>'row', '')::int, v_n + 1);
    v_code := nullif(btrim(coalesce(r->>'code', '')), '');
    v_name := nullif(btrim(coalesce(r->>'name', '')), '');
    v_brand := nullif(btrim(coalesce(r->>'brand', '')), '');
    v_cat_raw := nullif(app.norm_key(r->>'category'), '');
    v_format := nullif(btrim(coalesce(r->>'format', '')), '');
    v_price_raw := nullif(btrim(coalesce(r->>'price', '')), '');
    v_amb_raw := nullif(btrim(coalesce(r->>'ambassador_price', '')), '');
    v_av_raw := nullif(app.norm_key(r->>'available'), '');
    v_bag_raw := nullif(btrim(coalesce(r->>'bag_kg', '')), '');
    v_rat_raw := nullif(btrim(coalesce(r->>'daily_ration_g', '')), '');
    v_cat := case v_cat_raw when 'cibo' then 'Cibo' when 'food' then 'Cibo'
                            when 'snack' then 'Snack' when 'snacks' then 'Snack'
                            when 'accessori' then 'Accessori' when 'accessorio' then 'Accessori' when 'accessories' then 'Accessori'
                            when 'cura' then 'Cura' when 'care' then 'Cura' end;
    v_price := app.to_num(v_price_raw);
    v_amb := app.to_num(v_amb_raw);
    v_bag := app.to_num(v_bag_raw);
    v_rat := app.to_num(v_rat_raw);
    v_av := case when v_av_raw in ('si', 'sì', 's', 'yes', 'y', '1', 'true', 'vero', 'x', 'disponibile') then true
                 when v_av_raw in ('no', 'n', '0', 'false', 'falso', 'non disponibile', 'esaurito') then false end;
    v_msg := case
      when v_name is null then 'manca il nome del prodotto'
      when v_cat_raw is null then 'manca la categoria'
      when v_cat is null then 'categoria non riconosciuta'
      when v_price_raw is null then 'manca il prezzo'
      when v_price is null then 'prezzo non valido'
      when v_av_raw is null then 'manca Disponibile (sì o no)'
      when v_av is null then 'Disponibile deve essere sì o no'
      when v_amb_raw is not null and v_amb is null then 'prezzo Ambassador non valido'
      when v_bag_raw is not null and (v_bag is null or v_bag <= 0) then 'peso del sacco non valido'
      when v_rat_raw is not null and (v_rat is null or v_rat <= 0) then 'razione giornaliera non valida'
    end;
    v_key := app.norm_key(coalesce(v_code, v_name || ' | ' || coalesce(v_format, '')));
    if v_msg is null and v_key = any(v_seen) then
      v_msg := case when v_code is not null then 'codice doppio nel file' else 'prodotto doppio nel file' end;
    end if;
    if v_msg is null then
      v_seen := v_seen || v_key;
      v_valid := v_valid || jsonb_build_object('key', v_key, 'code', v_code, 'name', v_name, 'brand', v_brand, 'category', v_cat,
        'format', v_format, 'price', round(v_price, 2), 'ambassador_price', round(v_amb, 2), 'available', v_av,
        'bag_kg', v_bag, 'daily_ration_g', v_rat,
        'description', nullif(btrim(coalesce(r->>'description', '')), ''),
        'photo_file', nullif(btrim(coalesce(r->>'photo_file', '')), ''));
    else
      v_err := v_err || jsonb_build_object('row', v_row, 'msg', v_msg);
    end if;
  end loop;
  return jsonb_build_object('valid', v_valid, 'errors', v_err);
end $$;

create function app.products_preview(p_rows jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare v jsonb := app.read_product_rows(p_rows);
begin
  return jsonb_build_object(
    'read', jsonb_array_length(v->'valid'),
    'new', (select count(*) from jsonb_array_elements(v->'valid') x
             where not exists (select 1 from public.products p where p.key = x->>'key' and p.active)),
    'price_changes', (select count(*) from jsonb_array_elements(v->'valid') x
                       join public.products p on p.key = x->>'key' and p.active
                      where p.price <> (x->>'price')::numeric
                         or p.ambassador_price is distinct from (x->>'ambassador_price')::numeric),
    'hidden', (select count(*) from public.products p
                where p.active and not exists (select 1 from jsonb_array_elements(v->'valid') x where x->>'key' = p.key)),
    'errors', v->'errors');
end $$;

create function app.products_publish(p_rows jsonb, p_staff public.staff) returns jsonb
language plpgsql set search_path = '' as $$
declare v jsonb := app.read_product_rows(p_rows); v_prev jsonb := app.products_preview(p_rows);
begin
  if jsonb_array_length(v->'valid') = 0 then raise exception 'NO_PRODUCTS'; end if;
  insert into public.products as p (key, code, name, brand, category, format, price, ambassador_price, available, bag_kg, daily_ration_g, description, photo_file, active, updated_at)
  select x->>'key', x->>'code', x->>'name', x->>'brand', x->>'category', x->>'format', (x->>'price')::numeric, (x->>'ambassador_price')::numeric,
         (x->>'available')::boolean, (x->>'bag_kg')::numeric, (x->>'daily_ration_g')::numeric, x->>'description', x->>'photo_file', true, now()
    from jsonb_array_elements(v->'valid') x
  on conflict (key) do update set code = excluded.code, name = excluded.name, brand = excluded.brand, category = excluded.category,
    format = excluded.format, price = excluded.price, ambassador_price = excluded.ambassador_price, available = excluded.available,
    bag_kg = excluded.bag_kg, daily_ration_g = excluded.daily_ration_g, description = excluded.description,
    photo_file = excluded.photo_file, active = true, updated_at = now();
  update public.products p set active = false, updated_at = now()
   where p.active and not exists (select 1 from jsonb_array_elements(v->'valid') x where x->>'key' = p.key);
  insert into public.product_imports (staff_id, staff_name, products, added, price_changes, hidden, errors)
  values (p_staff.id, p_staff.name, (v_prev->>'read')::int, (v_prev->>'new')::int, (v_prev->>'price_changes')::int,
          (v_prev->>'hidden')::int, jsonb_array_length(v_prev->'errors'));
  insert into public.audit_log (staff_id, staff_name, action, details)
  values (p_staff.id, p_staff.name, 'products_published', v_prev - 'errors' || jsonb_build_object('errors', jsonb_array_length(v_prev->'errors')));
  return v_prev || jsonb_build_object('published', true);
end $$;

create function app.photo_path(p public.products) returns text language sql stable set search_path = '' as $$
  select ph.path || '?v=' || floor(extract(epoch from ph.updated_at))::bigint
    from public.product_photos ph
   where ph.file_key = coalesce(nullif(app.file_key(p.photo_file), ''), app.file_key(p.code))
$$;

create function app.catalog_state() returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'products', (select count(*) from public.products where active),
    'available', (select count(*) from public.products where active and available),
    'no_photo', (select count(*) from public.products p where p.active and app.photo_path(p) is null),
    'no_photo_names', (select coalesce(jsonb_agg(x.label), '[]'::jsonb) from (
        select coalesce(p.code || ' · ', '') || p.name as label from public.products p
         where p.active and app.photo_path(p) is null order by p.name limit 8) x),
    'photos', (select count(*) from public.product_photos),
    'last_import', (select jsonb_build_object('at', i.at, 'staff_name', i.staff_name, 'products', i.products)
                      from public.product_imports i order by i.at desc limit 1))
$$;

-- ------------------------------------------------------------------ orders
create function app.order_json(o public.orders) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', o.id, 'no', o.order_no, 'status', o.status, 'pickup', o.pickup, 'pickup_on', o.pickup_on,
    'total', o.total, 'created_at', o.created_at, 'ready_at', o.ready_at,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'detail', i.detail, 'qty', i.qty, 'unit_price', i.unit_price)
                              order by i.name), '[]'::jsonb) from public.order_items i where i.order_id = o.id))
$$;

-- Open orders, plus the ones closed in the last 14 days.
create function app.member_orders(p_member uuid) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(app.order_json(o) order by o.created_at desc), '[]'::jsonb)
    from public.orders o
   where o.member_id = p_member
     and (o.status in ('sent', 'ready') or coalesce(o.collected_at, o.cancelled_at) > now() - interval '14 days')
$$;

create function app.shop_state(p_member uuid, p_now timestamptz default now()) returns jsonb
language plpgsql stable set search_path = '' as $$
declare v_local timestamp := app.local_time(p_now); v_amb boolean;
begin
  select level = 'ambassador' into v_amb from public.members where id = p_member;
  return jsonb_build_object(
    'ambassador', coalesce(v_amb, false),
    'products', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'brand', p.brand, 'category', p.category,
                    'format', p.format, 'price', p.price, 'ambassador_price', p.ambassador_price, 'description', p.description,
                    'bag_kg', p.bag_kg, 'photo', app.photo_path(p))
                    order by array_position(array['Cibo', 'Snack', 'Accessori', 'Cura'], p.category), p.name), '[]'::jsonb)
                   from public.products p where p.active and p.available),
    'orders', app.member_orders(p_member),
    'pickup_today', exists (select 1 from app.day_slots(v_local::date) s where s.slot_time > v_local::time - interval '30 minutes'),
    'pickup_tomorrow', exists (select 1 from app.day_slots(v_local::date + 1)),
    'max_qty', app.setting('order_max_qty'));
end $$;

create function app.send_order(p_member uuid, p_items jsonb, p_pickup text, p_now timestamptz default now()) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_local timestamp := app.local_time(p_now); v_amb boolean; v_order uuid; v_total numeric := 0; v_max int := app.setting('order_max_qty')::int;
  it record;
begin
  select level = 'ambassador' into v_amb from public.members where id = p_member;
  if not found then raise exception 'MEMBER_NOT_FOUND'; end if;
  if p_pickup is null or p_pickup not in ('today', 'tomorrow', 'next_wash') then raise exception 'BAD_PICKUP'; end if;
  if jsonb_typeof(coalesce(p_items, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'EMPTY_ORDER'; end if;
  if p_pickup = 'today' and not exists (select 1 from app.day_slots(v_local::date) s where s.slot_time > v_local::time - interval '30 minutes') then
    raise exception 'PICKUP_CLOSED';
  end if;
  if p_pickup = 'tomorrow' and not exists (select 1 from app.day_slots(v_local::date + 1)) then raise exception 'PICKUP_CLOSED'; end if;
  if (select count(*) from public.orders where member_id = p_member and status in ('sent', 'ready')) >= app.setting('order_max_open')::int then
    raise exception 'TOO_MANY_ORDERS';
  end if;
  insert into public.orders (member_id, pickup, pickup_on, total, created_at)
  values (p_member, p_pickup, case p_pickup when 'today' then v_local::date when 'tomorrow' then v_local::date + 1 end, 0, p_now)
  returning id into v_order;
  for it in
    select (x->>'id')::uuid as product_id, sum((x->>'qty')::int) as qty
      from jsonb_array_elements(p_items) x group by 1
  loop
    if it.qty is null or it.qty < 1 or it.qty > v_max then raise exception 'BAD_QTY'; end if;
    insert into public.order_items (order_id, product_id, name, detail, qty, unit_price)
    select v_order, p.id, p.name, nullif(concat_ws(' · ', p.brand, p.format), ''), it.qty,
           case when v_amb and p.ambassador_price is not null then p.ambassador_price else p.price end
      from public.products p where p.id = it.product_id and p.active and p.available;
    if not found then raise exception 'PRODUCT_UNAVAILABLE'; end if;
  end loop;
  select sum(qty * unit_price) into v_total from public.order_items where order_id = v_order;
  update public.orders set total = v_total where id = v_order;
  return v_order;
end $$;

create function app.staff_orders_state(p_now timestamptz default now()) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'open', (select coalesce(jsonb_agg(app.order_json(o) || jsonb_build_object('member_id', o.member_id,
                'who', m.name || coalesce(' e ' || (select d.name from public.dogs d where d.member_id = m.id order by d.created_at limit 1), ''),
                'member_no', m.member_no)
              order by (o.status = 'ready'), o.created_at), '[]'::jsonb)
               from public.orders o join public.members m on m.id = o.member_id where o.status in ('sent', 'ready')),
    'collected_today', (select count(*) from public.orders
                         where status = 'collected' and app.local_time(collected_at)::date = app.local_time(p_now)::date),
    'today', app.local_time(p_now)::date)
$$;

-- ------------------------------------------------------------------ food timer
create function app.food_state(p_member uuid, p_now timestamptz default now()) returns jsonb language sql stable set search_path = '' as $$
  select (
    select jsonb_build_object('opened_on', f.opened_on, 'weeks', f.weeks,
      'ends_on', f.opened_on + round(f.weeks * 7)::int,
      'days_total', round(f.weeks * 7)::int,
      'days_left', f.opened_on + round(f.weeks * 7)::int - app.local_time(p_now)::date,
      'days_open', app.local_time(p_now)::date - f.opened_on,
      'product', (select jsonb_build_object('id', p.id, 'name', p.name, 'format', p.format, 'bag_kg', p.bag_kg,
                         'on_sale', p.active and p.available) from public.products p where p.id = f.product_id))
      from public.food_timers f
      join public.dogs d on d.id = f.dog_id
     where f.member_id = p_member
     order by d.created_at limit 1)
$$;

-- Member state now also carries the open orders and the food timer.
alter function app.member_state(uuid, timestamptz) rename to member_state_s2;

create function app.member_state(p_member uuid, p_now timestamptz default now()) returns jsonb
language plpgsql stable set search_path = '' as $$
declare v jsonb := app.member_state_s2(p_member, p_now);
begin
  if v is null then return null; end if;
  return v || jsonb_build_object('orders', app.member_orders(p_member), 'food', app.food_state(p_member, p_now));
end $$;

-- ------------------------------------------------------------------ customer app
create function public.club_shop() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_member uuid := app.my_member_id();
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  return app.shop_state(v_member);
end $$;

create function public.club_order_send(p_items jsonb, p_pickup text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_member uuid := app.my_member_id();
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  perform app.send_order(v_member, p_items, p_pickup);
  return app.shop_state(v_member);
end $$;

create function public.club_order_cancel(p_order uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_member uuid := app.my_member_id(); v_status text;
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  select status into v_status from public.orders where id = p_order and member_id = v_member for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_status <> 'sent' then raise exception 'ORDER_NOT_OPEN'; end if;
  update public.orders set status = 'cancelled', cancelled_at = now(), cancelled_by = 'member' where id = p_order;
  return app.shop_state(v_member);
end $$;

create function public.club_food_open(p_product uuid default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_member uuid := app.my_member_id(); v_dog uuid; v_old public.food_timers; v_product uuid; v_weeks numeric; v_est numeric;
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  select id into v_dog from public.dogs where member_id = v_member order by created_at limit 1;
  if v_dog is null then raise exception 'DOG_REQUIRED'; end if;
  select * into v_old from public.food_timers where dog_id = v_dog;
  v_product := coalesce(p_product, v_old.product_id);
  if p_product is not null and not exists (select 1 from public.products where id = p_product and active) then raise exception 'PRODUCT_UNAVAILABLE'; end if;
  select round(bag_kg * 1000 / daily_ration_g / 7, 1) into v_est from public.products
   where id = v_product and bag_kg > 0 and daily_ration_g > 0;
  -- Same product as before: keep the length the member has set. New product: start from the estimate.
  v_weeks := case when v_old.dog_id is not null and v_old.product_id is not distinct from v_product then v_old.weeks
                  else coalesce(v_est, v_old.weeks, app.setting('food_default_weeks')) end;
  v_weeks := greatest(1, least(30, v_weeks));
  insert into public.food_timers (dog_id, member_id, product_id, opened_on, weeks)
  values (v_dog, v_member, v_product, app.local_time(now())::date, v_weeks)
  on conflict (dog_id) do update set product_id = excluded.product_id, opened_on = excluded.opened_on, weeks = excluded.weeks, updated_at = now();
  return app.customer_state(v_member);
end $$;

create function public.club_food_weeks(p_weeks numeric) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_member uuid := app.my_member_id();
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  if p_weeks is null or p_weeks < 1 or p_weeks > 30 then raise exception 'BAD_WEEKS'; end if;
  update public.food_timers set weeks = p_weeks, updated_at = now() where member_id = v_member;
  return app.customer_state(v_member);
end $$;

create function public.club_food_stop() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_member uuid := app.my_member_id();
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  delete from public.food_timers where member_id = v_member;
  return app.customer_state(v_member);
end $$;

-- ------------------------------------------------------------------ staff app
create function public.staff_ping(p_token text) returns text language plpgsql stable security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  return s.name;
end $$;

create function public.staff_orders(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  return app.staff_orders_state();
end $$;

create function public.staff_order_set(p_token text, p_order uuid, p_status text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token); o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if p_status = 'ready' and o.status = 'sent' then
    update public.orders set status = 'ready', ready_at = now(), ready_by = s.id where id = o.id;
  elsif p_status = 'sent' and o.status = 'ready' then
    update public.orders set status = 'sent', ready_at = null, ready_by = null where id = o.id;
  elsif p_status = 'collected' and o.status in ('sent', 'ready') then
    update public.orders set status = 'collected', collected_at = now() where id = o.id;
  elsif p_status = 'cancelled' and o.status in ('sent', 'ready') then
    update public.orders set status = 'cancelled', cancelled_at = now(), cancelled_by = 'staff' where id = o.id;
  else
    raise exception 'ORDER_NOT_OPEN';
  end if;
  insert into public.audit_log (staff_id, staff_name, action, member_id, details)
  values (s.id, s.name, 'order_' || p_status, o.member_id, jsonb_build_object('order_no', o.order_no, 'total', o.total));
  return app.staff_orders_state();
end $$;

create function public.staff_catalog(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  return app.catalog_state();
end $$;

create function public.staff_products_preview(p_token text, p_rows jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  return app.products_preview(p_rows);
end $$;

create function public.staff_products_publish(p_token text, p_rows jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token); v jsonb;
begin
  v := app.products_publish(p_rows, s);
  return v || jsonb_build_object('catalog', app.catalog_state());
end $$;

-- Called by the photo upload function after it has stored the file.
create function public.staff_photo_saved(p_token text, p_file text, p_path text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token); v_key text := app.file_key(p_file);
begin
  if v_key = '' or coalesce(p_path, '') = '' then raise exception 'BAD_FILE'; end if;
  insert into public.product_photos (file_key, path) values (v_key, p_path)
  on conflict (file_key) do update set path = excluded.path, updated_at = now();
  return jsonb_build_object('file_key', v_key,
    'matched', exists (select 1 from public.products p
                        where p.active and coalesce(nullif(app.file_key(p.photo_file), ''), app.file_key(p.code)) = v_key));
end $$;

-- New bookings and new orders for the staff alert.
create or replace function public.staff_pulse(p_token text, p_since timestamp with time zone)
 returns jsonb language plpgsql stable security definer set search_path to '' as $function$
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
                    and b.created_at > coalesce(p_since, now() - interval '1 minute')),
    'orders', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'no', o.order_no, 'who', app.short_name(m.name), 'created_at', o.created_at)
                        order by o.created_at), '[]'::jsonb)
                 from public.orders o join public.members m on m.id = o.member_id
                where o.status = 'sent' and o.created_at > coalesce(p_since, now() - interval '1 minute')),
    'orders_open', (select count(*) from public.orders where status = 'sent'));
end $function$;

do $$
declare f text;
begin
  foreach f in array array['club_shop()', 'club_order_send(jsonb, text)', 'club_order_cancel(uuid)', 'club_food_open(uuid)',
                           'club_food_weeks(numeric)', 'club_food_stop()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['staff_ping(text)', 'staff_orders(text)', 'staff_order_set(text, uuid, text)', 'staff_catalog(text)',
                           'staff_products_preview(text, jsonb)', 'staff_products_publish(text, jsonb)', 'staff_photo_saved(text, text, text)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
