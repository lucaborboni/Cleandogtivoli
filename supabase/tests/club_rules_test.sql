-- Clean Dog Club · rule tests for stage 1.
-- Run the whole file in the Supabase SQL editor. It works inside a transaction and rolls back,
-- so it leaves no data behind. It ends with "ALL RULE TESTS PASSED" or stops at the first failure.

begin;

do $$
declare
  t0 timestamptz := '2026-01-10 10:00+01';
  st uuid; a uuid; b uuid; c uuid; r jsonb; s1 jsonb; s2 jsonb; op uuid; op2 uuid; v uuid; failed boolean;
begin
  insert into public.staff (name, pin_hash) values ('Test staff', 'x') returning id into st;
  -- This file tests paws, points and vouchers at a fixed level. Levels that change by themselves (stage 4)
  -- are tested in stage4_club_test.sql, so here the thresholds are out of reach (rolled back at the end).
  update public.settings set value = 100000 where key = 'level_club_threshold';
  update public.settings set value = 200000 where key = 'level_ambassador_threshold';

  -- three members: Friend (medium dog), Club (small dog), Ambassador (large dog)
  insert into public.members (member_no, qr_token, name, friend_code, privacy_consent_at, level)
    values ('T-1', 'T-QR-1', 'Anna', 'TEST01', t0, 'friend') returning id into a;
  insert into public.dogs (member_id, name, size) values (a, 'Luna', 'medium');
  insert into public.members (member_no, qr_token, name, friend_code, privacy_consent_at, level)
    values ('T-2', 'T-QR-2', 'Bruno', 'TEST02', t0, 'club') returning id into b;
  insert into public.dogs (member_id, name, size) values (b, 'Zoe', 'small');
  insert into public.members (member_no, qr_token, name, friend_code, privacy_consent_at, level)
    values ('T-3', 'T-QR-3', 'Carla', 'TEST03', t0, 'ambassador') returning id into c;
  insert into public.dogs (member_id, name, size) values (c, 'Otto', 'large');

  -- 1. One paw for each paid wash, whatever the dog's size. Washes earn no points.
  r := app.confirm_operation(a, st, 1, 0, false, false, t0);
  assert (r->'state'->'paws'->>'count')::int = 1, '1 wash = 1 paw (medium)';
  assert (r->'state'->'points'->>'balance')::int = 0, 'a wash earns no points';
  r := app.confirm_operation(b, st, 2, 0, false, false, t0);
  assert (r->'state'->'paws'->>'count')::int = 2, '2 washes = 2 paws (small)';
  r := app.confirm_operation(c, st, 1, 0, false, false, t0);
  assert (r->'state'->'paws'->>'count')::int = 1, '1 wash = 1 paw (large)';

  -- 2. Boutique purchases earn points by level and no paws: 1 / 1.5 / 2 per euro, rounded down.
  r := app.confirm_operation(a, st, 0, 42, false, false, t0);
  assert (r->>'points_added')::int = 42, 'Friend: 1 point per euro';
  assert (r->'state'->'paws'->>'count')::int = 1, 'a purchase earns no paws';
  r := app.confirm_operation(b, st, 0, 42, false, false, t0);
  assert (r->>'points_added')::int = 63, 'Club: 1.5 points per euro';
  r := app.confirm_operation(c, st, 0, 42.50, false, false, t0);
  assert (r->>'points_added')::int = 85, 'Ambassador: 2 points per euro';
  r := app.confirm_operation(b, st, 0, 0.50, false, false, t0);
  assert (r->>'points_added')::int = 0, 'points are rounded down';

  -- 3. Five paws give one free wash, valid 2 months; extra paws carry over.
  r := app.confirm_operation(a, st, 3, 0, false, false, t0 + interval '1 day');
  assert (r->'state'->'paws'->>'count')::int = 4, '4 paws, no free wash yet';
  assert jsonb_array_length(r->'state'->'free_washes') = 0, 'no free wash at 4 paws';
  r := app.confirm_operation(a, st, 2, 0, false, false, t0 + interval '2 days');
  assert (r->>'free_washes_unlocked')::int = 1, '5th paw unlocks a free wash';
  assert (r->'state'->'paws'->>'count')::int = 1, 'the 6th paw carries over';
  assert jsonb_array_length(r->'state'->'free_washes') = 1, 'one free wash ready';
  assert (r->'state'->'free_washes'->0->>'expires_at')::timestamptz = t0 + interval '2 days' + interval '2 months', 'free wash valid 2 months';

  -- 4. A free wash earns no paw, and cannot be used twice.
  r := app.confirm_operation(a, st, 0, 0, false, true, t0 + interval '10 days');
  assert (r->'state'->'paws'->>'count')::int = 1, 'a free wash earns no paw';
  assert jsonb_array_length(r->'state'->'free_washes') = 0, 'the free wash is used';
  failed := false;
  begin
    perform app.confirm_operation(a, st, 0, 0, false, true, t0 + interval '11 days');
  exception when others then failed := sqlerrm = 'NO_FREE_WASH'; end;
  assert failed, 'no second free wash';

  -- 5. A free wash not used within 2 months is lost.
  r := app.confirm_operation(b, st, 3, 0, false, false, t0 + interval '1 day');
  assert jsonb_array_length(r->'state'->'free_washes') = 1, 'Bruno has a free wash';
  s1 := app.member_state(b, t0 + interval '1 day' + interval '2 months' + interval '1 hour');
  assert jsonb_array_length(s1->'free_washes') = 0, 'free wash expired after 2 months';
  failed := false;
  begin
    perform app.confirm_operation(b, st, 0, 0, false, true, t0 + interval '1 day' + interval '2 months' + interval '1 hour');
  exception when others then failed := sqlerrm = 'NO_FREE_WASH'; end;
  assert failed, 'an expired free wash cannot be used';

  -- 6. Each paw expires 8 months after it was earned, and expired paws do not count towards a free wash.
  s1 := app.member_state(c, t0 + interval '8 months' - interval '1 hour');
  assert (s1->'paws'->>'count')::int = 1, 'paw still valid just before 8 months';
  s1 := app.member_state(c, t0 + interval '8 months' + interval '1 hour');
  assert (s1->'paws'->>'count')::int = 0, 'paw expired after 8 months';
  r := app.confirm_operation(c, st, 4, 0, false, false, t0 + interval '8 months' + interval '1 day');
  assert (r->'state'->'paws'->>'count')::int = 4, 'expired paw does not count';
  assert (r->>'free_washes_unlocked')::int = 0, 'no free wash from an expired paw';

  -- 7. The expiry date is shown only in the last 30 days.
  s1 := app.member_state(a, t0 + interval '2 days' + interval '8 months' - interval '31 days');
  assert s1->'paws'->'oldest_expires_at' = 'null'::jsonb, 'expiry hidden more than 30 days before';
  s1 := app.member_state(a, t0 + interval '2 days' + interval '8 months' - interval '29 days');
  assert s1->'paws'->'oldest_expires_at' <> 'null'::jsonb, 'expiry shown in the last 30 days';

  -- 8. Voucher: 100 points, boutique only, on a spend of 25 euro or more.
  --    Asking for it in the app does not touch the points; they come off when staff confirm.
  failed := false;
  begin
    perform app.confirm_operation(a, st, 0, 30, true, false, t0 + interval '12 days');
  exception when others then failed := sqlerrm = 'VOUCHER_NO_POINTS'; end;
  assert failed, 'no voucher under 100 points (Anna has 42)';
  r := app.confirm_operation(a, st, 0, 70, false, false, t0 + interval '12 days');
  assert (r->'state'->'points'->>'balance')::int = 112, 'Anna has 112 points';
  assert (r->'state'->'points'->>'vouchers_ready')::int = 1, 'one voucher ready';
  insert into public.vouchers (member_id, requested_at, requested_by, amount, points_cost)
    values (a, t0 + interval '13 days', 'member', 5, 100) returning id into v;
  s1 := app.member_state(a, t0 + interval '13 days');
  assert (s1->'points'->>'balance')::int = 112, 'asking for the voucher does not take points';
  assert s1->'voucher'->'pending' <> 'null'::jsonb, 'voucher waits for the till';
  failed := false;
  begin
    perform app.confirm_operation(a, st, 0, 24.99, true, false, t0 + interval '14 days');
  exception when others then failed := sqlerrm = 'VOUCHER_MIN_SPEND'; end;
  assert failed, 'voucher blocked under 25 euro';
  failed := false;
  begin
    perform app.confirm_operation(a, st, 2, 0, true, false, t0 + interval '14 days');
  exception when others then failed := sqlerrm = 'VOUCHER_MIN_SPEND'; end;
  assert failed, 'voucher cannot be used on washes';
  s1 := app.member_state(a, t0 + interval '14 days');
  r := app.confirm_operation(a, st, 0, 25, true, false, t0 + interval '14 days');
  op := (r->>'operation_id')::uuid;
  assert (r->'state'->'points'->>'balance')::int = 112 - 100 + 25, 'voucher takes 100 points, purchase adds 25';
  assert r->'state'->'voucher'->'pending' = 'null'::jsonb, 'voucher confirmed';
  assert (select confirmed_by from public.vouchers where id = v) = st, 'voucher confirmed by staff';

  -- 9. Undo puts everything back exactly, and is logged with the staff name.
  s2 := app.undo_operation(op, st, t0 + interval '14 days');
  assert s2 - 'unread' = s1 - 'unread', 'undo restores the exact state (points, pending voucher)';
  -- The card goes back exactly; the only new thing is one message telling the customer about the correction.
  assert (s2->>'unread')::int = (s1->>'unread')::int + 1, 'an undo leaves one message for the customer';
  assert (select count(*) from public.notifications where member_id = a and type = 'visit_undone' and ref = op::text) = 1, 'the message is about that operation';
  assert (select count(*) from public.notifications where operation_id = op) = 0, 'the messages of the undone visit are removed';
  assert (select count(*) from public.audit_log where operation_id = op and action = 'undo' and staff_name = 'Test staff') = 1, 'undo is logged';
  assert (select count(*) from public.audit_log where operation_id = op and action = 'operation' and staff_name = 'Test staff') = 1, 'operation is logged';
  failed := false;
  begin
    perform app.undo_operation(op, st, t0 + interval '14 days');
  exception when others then failed := sqlerrm = 'ALREADY_UNDONE'; end;
  assert failed, 'an operation is undone once only';

  -- 10. Undo of a wash that unlocked a free wash gives the earlier paws back.
  s1 := app.member_state(c, t0 + interval '8 months' + interval '2 days');
  r := app.confirm_operation(c, st, 2, 40, false, false, t0 + interval '8 months' + interval '2 days');
  op := (r->>'operation_id')::uuid;
  assert (r->>'free_washes_unlocked')::int = 1 and (r->'state'->'paws'->>'count')::int = 1, 'Carla unlocks a free wash';
  r := app.confirm_operation(c, st, 0, 10, false, false, t0 + interval '8 months' + interval '2 days');
  op2 := (r->>'operation_id')::uuid;
  failed := false;
  begin
    perform app.undo_operation(op, st, t0 + interval '8 months' + interval '2 days');
  exception when others then failed := sqlerrm = 'NOT_LATEST'; end;
  assert failed, 'only the latest operation of a member can be undone';
  perform app.undo_operation(op2, st, t0 + interval '8 months' + interval '2 days');
  s2 := app.undo_operation(op, st, t0 + interval '8 months' + interval '2 days');
  assert s2 - 'unread' = s1 - 'unread', 'undo gives back the 4 paws and removes the free wash and points';

  -- 11. Points expire 12 months after they were earned; the oldest are used first.
  --     Bruno: 63 points at t0, then 90 more six months later.
  r := app.confirm_operation(b, st, 0, 60, false, false, t0 + interval '6 months');
  assert (r->'state'->'points'->>'balance')::int = 153, 'Bruno has 63 + 90 points';
  r := app.confirm_operation(b, st, 0, 25, true, false, t0 + interval '7 months');
  assert (r->'state'->'points'->>'balance')::int = 153 - 100 + 37, 'voucher used';
  s1 := app.member_state(b, t0 + interval '12 months' + interval '1 hour');
  assert (s1->'points'->>'balance')::int = 90, 'the oldest points paid for the voucher, so nothing is left to expire';
  s1 := app.member_state(b, t0 + interval '18 months' + interval '1 hour');
  assert (s1->'points'->>'balance')::int = 37, 'points earned at month 6 expire at month 18';
  s1 := app.member_state(b, t0 + interval '19 months' + interval '1 hour');
  assert (s1->'points'->>'balance')::int = 0, 'all points expired after 12 months';
  s1 := app.member_state(c, t0 + interval '12 months' - interval '29 days');
  assert (s1->'points'->'expiring'->>'points')::int = 85, 'points about to expire are announced in the last 30 days';
  s1 := app.member_state(c, t0 + interval '12 months' - interval '31 days');
  assert s1->'points'->'expiring' = 'null'::jsonb, 'and not before';

  -- 12. A voucher applied by staff without a request in the app works the same, and its undo leaves nothing pending.
  r := app.confirm_operation(b, st, 0, 20, false, false, t0 + interval '8 months');
  assert (r->'state'->'points'->>'balance')::int = 120, 'Bruno is back to 120 points';
  s1 := app.member_state(b, t0 + interval '8 months');
  r := app.confirm_operation(b, st, 0, 25, true, false, t0 + interval '8 months');
  assert (r->'state'->'points'->>'balance')::int = 120 - 100 + 37, 'second voucher';
  s2 := app.undo_operation((r->>'operation_id')::uuid, st, t0 + interval '8 months');
  assert s2 - 'unread' = s1 - 'unread', 'undo of a staff voucher restores the state';

  -- 13. Level progress is recorded for washes (price by size) and purchases, never as an editable total.
  assert (select sum(amount) from public.level_progress_entries where member_id = a and voided_at is null and source = 'wash') = 6 * 20, 'wash spend by size';
  assert (select sum(amount) from public.level_progress_entries where member_id = a and voided_at is null and source = 'purchase') = 42 + 70, 'boutique spend';

  -- 14. Guard rails.
  failed := false;
  begin perform app.confirm_operation(a, st, 0, 0, false, false, t0 + interval '20 days');
  exception when others then failed := sqlerrm = 'NOTHING_TO_SAVE'; end;
  assert failed, 'empty operation refused';
  failed := false;
  begin perform app.confirm_operation(a, st, 9, 0, false, false, t0 + interval '20 days');
  exception when others then failed := sqlerrm = 'BAD_COINS'; end;
  assert failed, 'too many coins refused';
  failed := false;
  begin perform app.staff_auth('not-a-token');
  exception when others then failed := sqlerrm = 'SESSION_EXPIRED'; end;
  assert failed, 'no staff action without a valid shift';
end $$;

rollback;

select 'ALL RULE TESTS PASSED' as result;
