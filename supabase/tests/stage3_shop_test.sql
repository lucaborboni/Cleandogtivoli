-- Clean Dog Club · rule tests for stage 3 (shop: product file, orders, photos, food timer).
-- Run the whole file in the Supabase SQL editor. It works inside a transaction and rolls back,
-- so it leaves no data behind. It ends with "ALL STAGE 3 TESTS PASSED" or stops at the first failure.

begin;
do $$
declare
  t0 timestamptz := '2026-03-02 10:00 Europe/Rome';   -- a Monday, shop open
  st public.staff; a uuid; b uuid; r jsonb; o uuid; p1 uuid; p2 uuid; p3 uuid; failed boolean;
  rows1 jsonb := '[
    {"row":2,"code":"1001","name":"Crocchette Adult","brand":"Marca A","category":"Cibo","format":"12 kg","price":"54,90","ambassador_price":"49,90","available":"sì","bag_kg":"12","daily_ration_g":"250","photo_file":""},
    {"row":3,"code":"1002","name":"Snack dentali","category":"snack","format":"7 pezzi","price":"4.5","available":"SI"},
    {"row":4,"code":"1003","name":"Guinzaglio","category":"Accessori","price":"€ 19,00","available":"no"},
    {"row":5,"code":"1004","name":"","category":"Cura","price":"9","available":"si"},
    {"row":6,"code":"1005","name":"Shampoo","category":"Bagno","price":"9","available":"si"},
    {"row":7,"code":"1006","name":"Balsamo","category":"Cura","price":"","available":"si"},
    {"row":8,"code":"1007","name":"Spazzola","category":"Cura","price":"abc","available":"si"},
    {"row":9,"code":"1008","name":"Pettine","category":"Cura","price":"5","available":""},
    {"row":10,"code":"1001","name":"Doppione","category":"Cibo","price":"5","available":"si"}
  ]'::jsonb;
  rows2 jsonb := '[
    {"row":2,"code":"1001","name":"Crocchette Adult","brand":"Marca A","category":"Cibo","format":"12 kg","price":"57,90","ambassador_price":"49,90","available":"sì","bag_kg":"12","daily_ration_g":"250"},
    {"row":3,"code":"1003","name":"Guinzaglio","category":"Accessori","price":"19","available":"si"},
    {"row":4,"code":"1010","name":"Shampoo delicato","category":"Cura","format":"250 ml","price":"12","available":"si"}
  ]'::jsonb;
begin
  insert into public.staff (name, pin_hash) values ('Test staff', 'x') returning * into st;
  insert into public.members (member_no, qr_token, name, friend_code, privacy_consent_at, level)
    values ('T-1', 'T-QR-1', 'Anna Rossi', 'TEST01', t0, 'friend') returning id into a;
  insert into public.dogs (member_id, name, size) values (a, 'Luna', 'medium');
  insert into public.members (member_no, qr_token, name, friend_code, privacy_consent_at, level)
    values ('T-2', 'T-QR-2', 'Bruno Bianchi', 'TEST02', t0, 'ambassador') returning id into b;
  insert into public.dogs (member_id, name, size) values (b, 'Zoe', 'small');
  update public.products set active = false;   -- the test starts from an empty shop (rolled back at the end)

  -- 1. Numbers written the Italian way.
  assert app.to_num('54,90') = 54.90 and app.to_num('€ 19,00') = 19 and app.to_num('1.234,50') = 1234.50 and app.to_num('4.5') = 4.5, 'prices are read';
  assert app.to_num('abc') is null and app.to_num('') is null and app.to_num('-3') is null, 'bad numbers are refused';

  -- 2. Preview: products read, new ones, rows with errors (each with its row number and reason).
  r := app.products_preview(rows1);
  assert (r->>'read')::int = 3 and (r->>'new')::int = 3 and (r->>'price_changes')::int = 0, 'three good rows, all new';
  assert jsonb_array_length(r->'errors') = 6, 'six rows with errors';
  assert r->'errors' @> '[{"row":5,"msg":"manca il nome del prodotto"}]', 'missing name';
  assert r->'errors' @> '[{"row":6,"msg":"categoria non riconosciuta"}]', 'unknown category';
  assert r->'errors' @> '[{"row":7,"msg":"manca il prezzo"}]', 'missing price';
  assert r->'errors' @> '[{"row":8,"msg":"prezzo non valido"}]', 'bad price';
  assert r->'errors' @> '[{"row":9,"msg":"manca Disponibile (sì o no)"}]', 'missing availability';
  assert r->'errors' @> '[{"row":10,"msg":"codice doppio nel file"}]', 'duplicate code';
  assert (select count(*) from public.products where active) = 0, 'a preview changes nothing';

  -- 3. Publish: good rows go to the shop, rows with errors stay out.
  r := app.products_publish(rows1, st);
  assert (r->>'published')::boolean and (select count(*) from public.products where active) = 3, 'three products published';
  select id into p1 from public.products where key = '1001';
  select id into p2 from public.products where key = '1002';
  select id into p3 from public.products where key = '1003';
  assert (select price from public.products where id = p1) = 54.90 and (select category from public.products where id = p2) = 'Snack', 'values stored';
  assert (select count(*) from public.audit_log where action = 'products_published' and staff_name = 'Test staff') = 1, 'the import is logged';

  -- 4. The shop shows only available products; Ambassador prices only to Ambassadors.
  r := app.shop_state(a, t0);
  assert jsonb_array_length(r->'products') = 2, 'the unavailable product is not in the shop';
  assert not (r->>'ambassador')::boolean and (r->>'pickup_today')::boolean, 'Friend member, shop open today';

  -- 5. Orders: prices come from the catalogue, never from the phone.
  o := app.send_order(a, jsonb_build_array(jsonb_build_object('id', p1, 'qty', 1), jsonb_build_object('id', p2, 'qty', 2), jsonb_build_object('id', p2, 'qty', 1)), 'today', t0);
  assert (select total from public.orders where id = o) = 54.90 + 3 * 4.50, 'Friend pays the normal price; same product lines are merged';
  assert (select pickup_on from public.orders where id = o) = '2026-03-02', 'collection today';
  o := app.send_order(b, jsonb_build_array(jsonb_build_object('id', p1, 'qty', 2)), 'next_wash', t0);
  assert (select total from public.orders where id = o) = 2 * 49.90, 'Ambassador pays the Ambassador price';
  failed := false;
  begin perform app.send_order(a, jsonb_build_array(jsonb_build_object('id', p3, 'qty', 1)), 'today', t0); exception when others then failed := sqlerrm = 'PRODUCT_UNAVAILABLE'; end;
  assert failed, 'an unavailable product cannot be ordered';
  failed := false;
  begin perform app.send_order(a, '[]'::jsonb, 'today', t0); exception when others then failed := sqlerrm = 'EMPTY_ORDER'; end;
  assert failed, 'an empty basket is refused';
  failed := false;
  begin perform app.send_order(a, jsonb_build_array(jsonb_build_object('id', p2, 'qty', 99)), 'today', t0); exception when others then failed := sqlerrm = 'BAD_QTY'; end;
  assert failed, 'quantity limit';
  failed := false;
  begin perform app.send_order(a, jsonb_build_array(jsonb_build_object('id', p2, 'qty', 1)), 'tomorrow', t0 + interval '1 day'); exception when others then failed := sqlerrm = 'PICKUP_CLOSED'; end;
  assert failed, 'no collection on Wednesday (closed)';
  failed := false;
  begin perform app.send_order(a, jsonb_build_array(jsonb_build_object('id', p2, 'qty', 1)), 'today', t0 + interval '11 hours'); exception when others then failed := sqlerrm = 'PICKUP_CLOSED'; end;
  assert failed, 'no collection today after closing time';

  -- 6. Staff see the orders and mark them ready, collected.
  r := app.staff_orders_state(t0);
  assert jsonb_array_length(r->'open') = 2 and (r->'open'->0->>'who') = 'Anna Rossi e Luna', 'two orders to prepare, oldest first';
  assert jsonb_array_length(app.member_state(a, t0)->'orders') = 1, 'the member sees the order';
  update public.orders set status = 'ready', ready_at = t0 where member_id = a;
  assert (app.member_orders(a)->0->>'status') = 'ready', 'the member sees it is ready';

  -- 7. A new file: price change, a product back on sale, one new, one no longer listed.
  r := app.products_preview(rows2);
  assert (r->>'read')::int = 3 and (r->>'new')::int = 1 and (r->>'price_changes')::int = 1 and (r->>'hidden')::int = 1, 'preview of the second file';
  perform app.products_publish(rows2, st);
  assert (select price from public.products where id = p1) = 57.90, 'price updated';
  assert not (select active from public.products where id = p2), 'the product missing from the file is hidden';
  assert jsonb_array_length(app.shop_state(a, t0)->'products') = 3, 'three products on sale';
  assert (select unit_price from public.order_items where product_id = p1 and qty = 1) = 54.90, 'orders already sent keep their price';
  failed := false;
  begin perform app.products_publish('[{"row":2,"name":"","category":"Cibo","price":"1","available":"si"}]'::jsonb, st); exception when others then failed := sqlerrm = 'NO_PRODUCTS'; end;
  assert failed, 'a file with no good rows cannot empty the shop';

  -- 8. Photos are matched by the photo file name or, when empty, by the product code.
  insert into public.product_photos (file_key, path) values ('1001', '1001.jpg');
  assert (app.shop_state(a, t0)->'products'->0->>'photo') like '1001.jpg?v=%', 'photo matched by code';
  update public.products set photo_file = 'Crocchette.JPG' where id = p1;
  assert (app.shop_state(a, t0)->'products'->0->>'photo') is null, 'photo file name wins over the code';
  insert into public.product_photos (file_key, path) values (app.file_key('Crocchette.JPG'), 'crocchette.jpg');
  assert (app.shop_state(a, t0)->'products'->0->>'photo') like 'crocchette.jpg?v=%', 'photo matched by file name';
  assert (app.catalog_state()->>'no_photo')::int = 2, 'two products still without photo';

  -- 9. Food timer: the first estimate comes from bag weight and daily ration (12 kg at 250 g a day = 48 days).
  insert into public.food_timers (dog_id, member_id, product_id, opened_on, weeks)
  select d.id, a, p1, '2026-03-02', round(12 * 1000 / 250.0 / 7, 1) from public.dogs d where d.member_id = a;
  r := app.food_state(a, t0 + interval '10 days');
  assert (r->>'weeks')::numeric = 6.9 and (r->>'days_total')::int = 48 and (r->>'days_left')::int = 38 and (r->>'ends_on') = '2026-04-19', 'food timer dates';
  assert (r->'product'->>'name') = 'Crocchette Adult', 'food timer product';
end $$;
rollback;
select 'ALL STAGE 3 TESTS PASSED' as result;
