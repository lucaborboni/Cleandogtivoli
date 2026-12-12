-- Shop: three more categories (Masticativi, Cosmesi, Integratori) and the list of the most ordered products.

alter table public.products drop constraint products_category_check;
alter table public.products add constraint products_category_check
  check (category in ('Cibo', 'Snack', 'Masticativi', 'Cosmesi', 'Integratori', 'Accessori', 'Cura'));

-- The product file reader learns the new category names. Only the list of names changes; the rest of the checks stay.
do $do$
declare v_def text; v_old text; v_new text;
begin
  v_def := pg_get_functiondef('app.read_product_rows(jsonb)'::regprocedure);
  v_old := $q$when 'cura' then 'Cura' when 'care' then 'Cura' end;$q$;
  v_new := $q$when 'cura' then 'Cura' when 'care' then 'Cura'
                            when 'masticativi' then 'Masticativi' when 'masticativo' then 'Masticativi' when 'chews' then 'Masticativi'
                            when 'cosmesi' then 'Cosmesi' when 'cosmetica' then 'Cosmesi' when 'cosmetici' then 'Cosmesi' when 'cosmetics' then 'Cosmesi'
                            when 'integratori' then 'Integratori' when 'integratore' then 'Integratori' when 'supplements' then 'Integratori' end;$q$;
  if position(v_old in v_def) = 0 then raise exception 'read_product_rows: category list not found'; end if;
  execute replace(v_def, v_old, v_new);
end $do$;

-- The shop as the customer sees it: products in category order, plus the most ordered ones.
-- "Most ordered" = the 6 products with the highest quantity in orders of the last 90 days (cancelled orders do not count).
create or replace function app.shop_state(p_member uuid, p_now timestamptz default now()) returns jsonb
language plpgsql stable set search_path = '' as $$
declare v_local timestamp := app.local_time(p_now); v_amb boolean;
begin
  select level = 'ambassador' into v_amb from public.members where id = p_member;
  return jsonb_build_object(
    'ambassador', coalesce(v_amb, false),
    'products', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'brand', p.brand, 'category', p.category,
                    'format', p.format, 'price', p.price, 'ambassador_price', p.ambassador_price, 'description', p.description,
                    'bag_kg', p.bag_kg, 'photo', app.photo_path(p))
                    order by array_position(array['Cibo', 'Snack', 'Masticativi', 'Cosmesi', 'Integratori', 'Accessori', 'Cura'], p.category),
                             p.brand nulls last, p.name, p.format), '[]'::jsonb)
                   from public.products p where p.active and p.available),
    'top', (select coalesce(jsonb_agg(t.product_id order by t.q desc, t.name), '[]'::jsonb)
              from (select oi.product_id, sum(oi.qty) as q, p.name
                      from public.order_items oi
                      join public.orders o on o.id = oi.order_id
                      join public.products p on p.id = oi.product_id
                     where o.cancelled_at is null and o.created_at > p_now - interval '90 days' and p.active and p.available
                     group by oi.product_id, p.name
                     order by sum(oi.qty) desc, p.name limit 6) t),
    'orders', app.member_orders(p_member),
    'pickup_today', exists (select 1 from app.day_slots(v_local::date) s where s.slot_time > v_local::time - interval '30 minutes'),
    'pickup_tomorrow', exists (select 1 from app.day_slots(v_local::date + 1)),
    'max_qty', app.setting('order_max_qty'));
end $$;
