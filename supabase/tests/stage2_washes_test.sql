-- Clean Dog Club · rule tests for stage 2 (bookings and wash packages).
-- Run the whole file in the Supabase SQL editor. It works inside a transaction and rolls back,
-- so it leaves no data behind. It ends with "ALL STAGE 2 TESTS PASSED" or stops at the first failure.

begin;

do $$
declare
  mon date := '2026-03-02';                          -- a Monday; shop time is Europe/Rome
  t0 timestamptz := '2026-03-02 08:00 Europe/Rome';
  st uuid; a uuid; b uuid; c uuid; r jsonb; bk uuid; bk2 uuid; op uuid; pk uuid; n int; failed boolean;
begin
  insert into public.staff (name, pin_hash) values ('Test staff', 'x') returning id into st;
  insert into public.members (member_no, qr_token, name, friend_code, privacy_consent_at)
    values ('T-1', 'T-QR-1', 'Anna Rossi', 'TEST01', t0) returning id into a;
  insert into public.dogs (member_id, name, size) values (a, 'Luna', 'medium');
  insert into public.members (member_no, qr_token, name, friend_code, privacy_consent_at)
    values ('T-2', 'T-QR-2', 'Bruno Bianchi', 'TEST02', t0) returning id into b;
  insert into public.dogs (member_id, name, size) values (b, 'Zoe', 'small');
  insert into public.members (member_no, qr_token, name, friend_code, privacy_consent_at)
    values ('T-3', 'T-QR-3', 'Carla Verdi', 'TEST03', t0) returning id into c;
  insert into public.dogs (member_id, name, size) values (c, 'Otto', 'large');

  -- 1. Slots come from the opening hours: 30 minutes each, the last one ends at closing time.
  select count(*) into n from app.day_slots(mon);
  assert n = 17, 'Monday has 17 slots (8 morning, 9 afternoon)';
  assert (select min(slot_time) from app.day_slots(mon)) = time '09:00', 'Monday opens at 9:00';
  assert (select max(slot_time) from app.day_slots(mon) where half = 'am') = time '12:30', 'last morning slot 12:30';
  assert (select max(slot_time) from app.day_slots(mon)) = time '19:00', 'last slot 19:00 (closing 19:30)';
  assert (select count(*) from app.day_slots(mon + 2)) = 0, 'Wednesday is closed';
  assert (select count(*) from app.day_slots(mon + 6)) = 14, 'Sunday has 14 slots';
  assert (select min(slot_time) from app.day_slots(mon + 6)) = time '09:30', 'Sunday opens at 9:30';
  assert (select max(slot_time) from app.day_slots(mon + 6)) = time '18:30', 'Sunday last slot 18:30';

  -- 2. One tub: the first booking wins, the second is told the slot was taken.
  bk := app.book_slot(a, mon, '10:00', t0);
  failed := false;
  begin perform app.book_slot(b, mon, '10:00', t0); exception when others then failed := sqlerrm = 'SLOT_TAKEN'; end;
  assert failed, 'second booking on the same slot = SLOT_TAKEN';
  failed := false;
  begin perform app.book_slot(a, mon, '11:00', t0); exception when others then failed := sqlerrm = 'ALREADY_BOOKED'; end;
  assert failed, 'one open booking per member';
  assert (app.member_state(a, t0)->'booking'->>'time') = '10:00', 'the member sees the booking';

  -- 3. No booking less than 30 minutes ahead, outside opening hours, or too far ahead.
  failed := false;
  begin perform app.book_slot(b, mon, '09:30', t0 + interval '75 minutes'); exception when others then failed := sqlerrm = 'SLOT_TOO_SOON'; end;
  assert failed, '15 minutes ahead = SLOT_TOO_SOON';
  bk2 := app.book_slot(b, mon, '09:30', t0 + interval '60 minutes');
  assert bk2 is not null, 'exactly 30 minutes ahead is allowed';
  failed := false;
  begin perform app.book_slot(c, mon + 2, '10:00', t0); exception when others then failed := sqlerrm = 'SLOT_CLOSED'; end;
  assert failed, 'closed day = SLOT_CLOSED';
  failed := false;
  begin perform app.book_slot(c, mon, '13:00', t0); exception when others then failed := sqlerrm = 'SLOT_CLOSED'; end;
  assert failed, 'lunch break = SLOT_CLOSED';
  failed := false;
  begin perform app.book_slot(c, mon, '19:30', t0); exception when others then failed := sqlerrm = 'SLOT_CLOSED'; end;
  assert failed, 'closing time is not a slot';
  failed := false;
  begin perform app.book_slot(c, mon + 15, '10:00', t0); exception when others then failed := sqlerrm = 'SLOT_CLOSED'; end;
  assert failed, 'more than 14 days ahead = SLOT_CLOSED';

  -- 4. Cancel up to one hour before; the slot is free again at once.
  failed := false;
  begin perform app.cancel_booking(a, bk, t0 + interval '90 minutes'); exception when others then failed := sqlerrm = 'TOO_LATE_TO_CANCEL'; end;
  assert failed, '30 minutes before = TOO_LATE_TO_CANCEL';
  perform app.cancel_booking(a, bk, t0 + interval '60 minutes');
  assert app.member_state(a, t0)->'booking' = 'null'::jsonb, 'cancelled booking is gone';
  bk := app.book_slot(c, mon, '10:00', t0);
  assert bk is not null, 'a cancelled slot can be booked by someone else';

  -- 5. A blocked slot cannot be booked; reopened, it can.
  insert into public.bookings (kind, slot_date, slot_time, status, reason, staff_id)
    values ('block', mon, '16:00', 'blocked', 'phone', st) returning id into bk2;
  failed := false;
  begin perform app.book_slot(a, mon, '16:00', t0); exception when others then failed := sqlerrm = 'SLOT_TAKEN'; end;
  assert failed, 'blocked slot = SLOT_TAKEN';
  update public.bookings set status = 'reopened' where id = bk2;
  bk2 := app.book_slot(a, mon, '16:00', t0);
  assert bk2 is not null, 'reopened slot can be booked';
  perform app.cancel_booking(a, bk2, t0);

  -- 6. A member with a booking who is washed at that time is marked as arrived; undo puts it back.
  r := app.confirm_operation(c, st, 1, 0, false, false, t0 + interval '115 minutes');   -- 09:55, booking at 10:00
  assert (r->>'booking_arrived')::boolean and not (r->>'slot_blocked')::boolean, 'booked member = arrived, no extra block';
  assert (select status from public.bookings where id = bk) = 'arrived', 'booking status is arrived';
  perform app.undo_operation((r->>'operation_id')::uuid, st, t0 + interval '116 minutes');
  assert (select status from public.bookings where id = bk) = 'booked', 'undo: booking back to booked';

  -- 7. A walk-in wash blocks the current slot; undo reopens it. Outside opening hours nothing is blocked.
  r := app.confirm_operation(a, st, 1, 0, false, false, t0 + interval '190 minutes');   -- 11:10
  assert (r->>'slot_blocked')::boolean, 'walk-in wash blocks the current slot';
  assert exists (select 1 from public.bookings where slot_date = mon and slot_time = '11:00' and status = 'blocked' and reason = 'wash'),
    'the 11:00 slot is blocked';
  failed := false;
  begin bk2 := app.book_slot(a, mon + 7, '11:00', t0); exception when others then failed := true; end;
  assert not failed, 'the same time next week is still free';
  perform app.cancel_booking(a, bk2, t0);
  perform app.undo_operation((r->>'operation_id')::uuid, st, t0 + interval '191 minutes');
  assert not exists (select 1 from public.bookings where slot_date = mon and slot_time = '11:00' and status = 'blocked'),
    'undo reopens the slot';
  assert (app.member_state(a, t0)->'paws'->>'count')::int = 0, 'undo also removes the paw';
  r := app.confirm_operation(a, st, 1, 0, false, false, t0 + interval '2 days 3 hours');  -- Wednesday 11:00, closed
  assert not (r->>'slot_blocked')::boolean, 'no slot to block on a closed day';
  perform app.undo_operation((r->>'operation_id')::uuid, st, t0 + interval '2 days 3 hours');

  -- 8. Packages: price by dog size, one at a time, washes counted down, no paws.
  r := app.confirm_operation(a, st, 0, 0, false, false, t0, 'smart', 0);
  assert (r->>'package_price')::numeric = 64, 'Smart for a medium dog costs 64';
  assert (r->'state'->'package'->'active'->>'washes_left')::int = 4, 'Smart has 4 washes';
  assert (r->'state'->'package'->'active'->>'expires_at') is null, 'Smart never expires';
  assert (select sum(amount) from public.level_progress_entries where member_id = a and voided_at is null and source <> 'head_start') = 64,
    'the package price counts towards the level';
  failed := false;
  begin perform app.confirm_operation(a, st, 0, 0, false, false, t0, 'dinamico', 0); exception when others then failed := sqlerrm = 'PACKAGE_ACTIVE'; end;
  assert failed, 'one package at a time';
  r := app.confirm_operation(a, st, 0, 0, false, false, t0 + interval '1 day', null, 1);
  assert (r->'state'->'package'->'active'->>'washes_left')::int = 3, 'one wash used: 3 left';
  assert (r->'state'->'paws'->>'count')::int = 0, 'package washes earn no paws';
  assert (r->'state'->>'last_wash_at') is not null, 'a package wash counts as the last wash';
  failed := false;
  begin perform app.confirm_operation(a, st, 0, 0, false, false, t0 + interval '2 days', null, 4); exception when others then failed := sqlerrm = 'PACKAGE_NOT_ENOUGH'; end;
  assert failed, 'cannot use more washes than are left';

  -- 9. Undo gives the package wash back.
  r := app.confirm_operation(a, st, 0, 0, false, false, t0 + interval '3 days', null, 1);
  assert (r->'state'->'package'->'active'->>'washes_left')::int = 2, 'second wash used: 2 left';
  r := app.undo_operation((r->>'operation_id')::uuid, st, t0 + interval '3 days');
  assert (r->'package'->'active'->>'washes_left')::int = 3, 'undo: 3 left again';

  -- 10. Used down to zero: the package ends and a new one can start.
  r := app.confirm_operation(a, st, 0, 0, false, false, t0 + interval '4 days', null, 3);
  assert r->'state'->'package'->'active' = 'null'::jsonb, 'package used down to zero is finished';
  failed := false;
  begin perform app.confirm_operation(a, st, 0, 0, false, false, t0 + interval '5 days', null, 1); exception when others then failed := sqlerrm = 'NO_PACKAGE'; end;
  assert failed, 'no package left = NO_PACKAGE';
  r := app.confirm_operation(a, st, 0, 0, false, false, t0 + interval '5 days', 'dinamico', 1);
  assert (r->>'package_price')::numeric = 126 and (r->'state'->'package'->'active'->>'washes_left')::int = 8,
    'Dinamico medium 126, activated and first wash used in one visit';

  -- 11. A request from the app becomes the package when staff activate it; undo returns it to a request.
  insert into public.packages (member_id, type, requested_at, requested_by) values (b, 'dinamico', t0, 'member') returning id into pk;
  assert (app.member_state(b, t0)->'package'->'request'->>'type') = 'dinamico', 'the request is visible';
  assert app.member_state(b, t0)->'package'->'active' = 'null'::jsonb, 'a request is not an active package';
  r := app.confirm_operation(b, st, 0, 0, false, false, t0, 'dinamico', 0);
  op := (r->>'operation_id')::uuid;
  assert (r->>'package_price')::numeric = 99, 'Dinamico for a small dog costs 99';
  assert (r->'state'->'package'->'active'->>'id')::uuid = pk, 'the requested package is the one activated';
  assert (r->'state'->'package'->'active'->>'washes_left')::int = 9, 'Dinamico has 9 washes';
  r := app.undo_operation(op, st, t0);
  assert r->'package'->'active' = 'null'::jsonb and (r->'package'->'request'->>'id')::uuid = pk, 'undo: back to a request';
  assert coalesce((select sum(amount) from public.level_progress_entries where member_id = b and voided_at is null and source <> 'head_start'), 0) = 0,
    'undo: level progress removed';

  -- 12. Illimitato: unlimited washes for 12 months from activation.
  r := app.confirm_operation(c, st, 0, 0, false, false, t0, 'illimitato', 0);
  assert (r->>'package_price')::numeric = 180, 'Illimitato for a large dog costs 180';
  assert (r->'state'->'package'->'active'->>'washes_left') is null, 'Illimitato has no wash count';
  r := app.confirm_operation(c, st, 0, 0, false, false, t0 + interval '11 months', null, 4);
  assert r->'state'->'package'->'active' <> 'null'::jsonb, 'still active after 11 months and many washes';
  assert (app.member_state(c, t0 + interval '11 months 15 days')->'package'->'active'->>'expiring_soon')::boolean,
    'the end date shows in the last 30 days';
  assert app.member_state(c, t0 + interval '12 months 1 day')->'package'->'active' = 'null'::jsonb, 'ended after 12 months';
  failed := false;
  begin perform app.confirm_operation(c, st, 0, 0, false, false, t0 + interval '12 months 1 day', null, 1); exception when others then failed := sqlerrm = 'NO_PACKAGE'; end;
  assert failed, 'expired Illimitato cannot be used';

  -- 13. Guard rails.
  failed := false;
  begin perform app.confirm_operation(b, st, 0, 0, false, false, t0, 'gold', 0); exception when others then failed := sqlerrm = 'BAD_PACKAGE'; end;
  assert failed, 'unknown package type is refused';
  update public.dogs set size = null where member_id = b;
  failed := false;
  begin perform app.confirm_operation(b, st, 0, 0, false, false, t0, 'smart', 0); exception when others then failed := sqlerrm = 'DOG_SIZE_REQUIRED'; end;
  assert failed, 'a package needs the dog size';
end $$;

rollback;
select 'ALL STAGE 2 TESTS PASSED' as result;
