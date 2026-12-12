-- Clean Dog Club · rule tests for stage 4 (club: levels, friends, monthly challenge, messages, owner rules, privacy).
-- Run the whole file in the Supabase SQL editor. It works inside a transaction and rolls back,
-- so it leaves no data behind. It ends with "ALL STAGE 4 TESTS PASSED" or stops at the first failure.

begin;
do $$
declare
  t0 timestamptz := '2026-03-02 10:00 Europe/Rome';   -- a Monday, shop open
  st public.staff; ow public.staff; a uuid; b uuid; i uuid; f uuid; g uuid; l uuid; m uuid; n uuid; p uuid; q uuid; rr uuid;
  r jsonb; op uuid; k int; failed boolean; o1 uuid; o2 uuid; o3 uuid; v_pts int;
begin
  insert into public.staff (name, pin_hash) values ('Test staff', 'x') returning * into st;
  insert into public.staff (name, pin_hash, is_owner) values ('Test owner', 'y', true) returning * into ow;
  insert into public.staff_sessions (staff_id, token_hash, expires_at) values (st.id, app.hash_token('tok-staff'), now() + interval '1 hour');
  insert into public.staff_sessions (staff_id, token_hash, expires_at) values (ow.id, app.hash_token('tok-owner'), now() + interval '1 hour');
  insert into public.members (member_no, qr_token, name, friend_code, privacy_consent_at, created_at)
    values ('T-A', 'T-QR-A', 'Anna Rossi', 'TESTA1', t0, t0) returning id into a;
  insert into public.dogs (member_id, name, size) values (a, 'Luna', 'medium');
  insert into public.members (member_no, qr_token, name, friend_code, privacy_consent_at, created_at, invited_by)
    values ('T-B', 'T-QR-B', 'Bruno Bianchi', 'TESTB1', t0, t0, a) returning id into b;
  insert into public.dogs (member_id, name, size) values (b, 'Zoe', 'medium');

  -- 1. New members start 10% of the way to Club; an invited friend has the first wash at half price.
  r := app.level_state(a, t0);
  assert r->>'level' = 'friend' and r->>'next' = 'club' and (r->>'pct')::int = 10, 'head start is 10% towards Club';
  assert not (r ? 'spend') and not (r ? 'amount'), 'no euro amounts in the level state';
  assert (select reward_until from public.referrals where friend_id = b and inviter_id = a) = t0 + interval '6 months', 'referral with a 6-month reward period';
  assert (app.friends_state(b, t0)->'welcome'->>'price')::numeric = 10, 'friend sees the first wash at half price';
  assert app.friends_state(a, t0)->'welcome' = 'null'::jsonb or app.friends_state(a, t0)->>'welcome' is null, 'no welcome offer without an invite';

  -- 2. Percentage towards the next level: washes and boutique together, over 12 months.
  r := app.confirm_operation(a, st.id, 0, 80, false, false, t0 + interval '1 day');
  assert (app.level_state(a, t0 + interval '1 day')->>'pct')::int = 50, '20 head start + 80 spent = 50% of 200';
  assert r->>'level_after' = 'friend', 'still Friend';

  -- 3. Club at 200: the level changes after the purchase, lasts 12 months, and the new rate applies from the next visit.
  r := app.confirm_operation(a, st.id, 0, 100, false, false, t0 + interval '2 days');
  op := (r->>'operation_id')::uuid;
  assert r->>'level_before' = 'friend' and r->>'level_after' = 'club' and (r->>'points_added')::int = 100, 'Club reached, this purchase still at 1 point per euro';
  assert (select level_ends_at from public.members where id = a) = date '2027-03-04', 'the level lasts 12 months';
  assert (select count(*) from public.notifications where member_id = a and type = 'level_up') = 1, 'level change is announced';
  perform app.undo_operation(op, st.id, t0 + interval '2 days 1 hour');
  assert (select level || coalesce(level_ends_at::text, '-') from public.members where id = a) = 'friend-', 'undo takes the level back';
  assert (select count(*) from public.notifications where member_id = a and type = 'level_up') = 0, 'undo removes the announcement';
  assert (select count(*) from public.level_changes where member_id = a and voided_at is null) = 0, 'undo voids the level change';
  r := app.confirm_operation(a, st.id, 0, 100, false, false, t0 + interval '2 days 2 hours');
  assert (select level from public.members where id = a) = 'club', 'Club again after redoing the purchase';
  r := app.confirm_operation(a, st.id, 0, 10, false, false, t0 + interval '3 days');
  assert (r->>'points_added')::int = 15, 'Club earns 1.5 points per euro';
  r := app.level_state(a, t0 + interval '3 days');
  assert r->>'next' = 'ambassador' and (r->>'pct')::int = 42 and (r->>'keep_pct')::int = 100, '210 of 500 = 42% towards Ambassador';
  assert exists (select 1 from jsonb_array_elements(app.member_history(a, t0 + interval '3 days')) e where e->>'kind' = 'level_club'), 'history shows the level';

  -- 4. Friend's first paid wash: half price for the friend, 1 paw for the member. Only the first one.
  r := app.confirm_operation(b, st.id, 1, 0, false, false, t0 + interval '4 days');
  op := (r->>'operation_id')::uuid;
  assert (r->>'friend_discount')::numeric = 10, 'first wash at half price';
  assert (app.level_state(b, t0 + interval '4 days')->>'pct')::int = 15, 'the friend progresses on what was paid (20 + 10 of 200)';
  assert (select count(*) from public.paw_entries where member_id = a and source = 'friend' and voided_at is null) = 1, 'the member gets 1 paw';
  assert (app.member_state(a, t0 + interval '4 days')->'paws'->>'count')::int = 1, 'the paw is on the member card';
  assert (app.friends_state(a, t0 + interval '4 days')->>'active')::int = 1, '1 active friend';
  assert (select count(*) from public.notifications where member_id = a and type = 'friend_first_wash') = 1, 'the member is told';
  perform app.undo_operation(op, st.id, t0 + interval '4 days 1 hour');
  assert (select first_wash_at from public.referrals where friend_id = b) is null, 'undo: first wash is open again';
  assert (select count(*) from public.paw_entries where member_id = a and source = 'friend' and voided_at is null) = 0, 'undo: the paw goes back';
  assert (select count(*) from public.notifications where member_id = a and type = 'friend_first_wash') = 0, 'undo: message removed';
  r := app.confirm_operation(b, st.id, 1, 0, false, false, t0 + interval '4 days 2 hours');
  assert (r->>'friend_discount')::numeric = 10, 'half price again after the undo';
  r := app.confirm_operation(b, st.id, 1, 0, false, false, t0 + interval '5 days');
  assert (r->>'friend_discount')::numeric = 0, 'second wash at full price';
  assert (select count(*) from public.paw_entries where member_id = a and source = 'friend' and voided_at is null) = 1, 'only one paw per friend';

  -- 5. Friend's boutique spend: 1 point for every 2 euro to the member, for 6 months. Challenge: 1 wash + 1 purchase.
  r := app.confirm_operation(b, st.id, 0, 45, false, false, t0 + interval '6 days');
  assert (select coalesce(sum(points), 0) from public.point_entries where member_id = a and source = 'friend' and voided_at is null) = 22, '45 euro spent by the friend = 22 points';
  assert (app.member_state(b, t0 + interval '6 days')->'points'->>'balance')::int = 45, 'the friend earns their own points too';
  assert (r->>'challenge_done')::boolean, 'challenge of the month completed';
  assert (app.level_state(b, t0 + interval '6 days')->>'pct')::int = 52, 'challenge gives 5% extra progress (20+10+20+45+10 = 105 of 200)';
  assert (app.member_state(b, t0 + interval '6 days')->'paws'->>'count')::int = 2 and (app.member_state(b, t0 + interval '6 days')->'points'->>'balance')::int = 45, 'the challenge gives no paws and no points';
  assert not (app.challenge_state(a, t0 + interval '6 days')->>'done')::boolean and (app.challenge_state(a, t0 + interval '6 days')->>'steps_done')::int = 1, 'a purchase alone does not complete the challenge';
  assert (app.challenge_state(b, t0 + interval '40 days')->>'steps_done')::int = 0, 'a new challenge every month';
  r := app.confirm_operation(b, st.id, 0, 40, false, false, t0 + interval '6 months 2 days');
  assert (select coalesce(sum(points), 0) from public.point_entries where member_id = a and source = 'friend' and voided_at is null) = 22, 'no friend points after 6 months';

  -- 6. Milestones: 3 active friends = 1 free wash, 5 = Club for 12 months, 10 = Ambassador for 12 months.
  insert into public.members (member_no, qr_token, name, friend_code, privacy_consent_at, created_at)
    values ('T-I', 'T-QR-I', 'Irene Verdi', 'TESTI1', t0, t0 + interval '9 days') returning id into i;
  insert into public.dogs (member_id, name, size) values (i, 'Kira', 'small');
  for k in 1..10 loop
    insert into public.members (member_no, qr_token, name, friend_code, privacy_consent_at, created_at, invited_by)
      values ('T-F' || k, 'T-QR-F' || k, 'Amico ' || k, 'TESTF' || k, t0, t0 + interval '9 days', i) returning id into f;
    insert into public.dogs (member_id, name, size) values (f, 'Dog' || k, 'small');
    r := app.confirm_operation(f, st.id, 1, 0, false, false, t0 + interval '10 days' + make_interval(hours => k));
    op := (r->>'operation_id')::uuid;
    if k = 2 then
      assert (select count(*) from public.free_washes where member_id = i and voided_at is null) = 0, 'no reward with 2 friends';
    elsif k = 3 then
      assert (select count(*) from public.free_washes where member_id = i and voided_at is null and source = 'friends') = 1, '3 friends: 1 free wash';
    elsif k = 4 then
      assert (select level from public.members where id = i) = 'friend', 'still Friend with 4 friends';
    elsif k = 5 then
      assert (select level || level_ends_at::text from public.members where id = i) = 'club2027-03-12', '5 friends: Club for 12 months';
      assert (select count(*) from public.free_washes where member_id = i and voided_at is null and source = 'paws') = 1, '5 friend paws also fill the wash card';
    end if;
  end loop;
  assert (select level from public.members where id = i) = 'ambassador', '10 friends: Ambassador';
  assert (select count(*) from public.friend_rewards where member_id = i) = 3, 'each milestone is given once';
  assert (select count(*) from public.free_washes where member_id = i and voided_at is null and source = 'friends') = 1, 'the friends free wash is not repeated';
  perform app.undo_operation(op, st.id, t0 + interval '10 days 11 hours');
  assert (select level || level_ends_at::text from public.members where id = i) = 'club2027-03-12', 'undo of the 10th friend: back to Club';
  assert (select count(*) from public.friend_rewards where member_id = i) = 2 and (app.friends_state(i, t0 + interval '11 days')->>'active')::int = 9, 'undo: 9 active friends';
  insert into public.members (member_no, qr_token, name, friend_code, privacy_consent_at, created_at, invited_by)
    values ('T-G', 'T-QR-G', 'Gino Neri', 'TESTG1', t0, t0 + interval '11 days', b) returning id into g;
  insert into public.dogs (member_id, name, size) values (g, 'Rex', 'small');
  perform app.confirm_operation(g, st.id, 1, 0, false, false, t0 + interval '11 days');
  assert (select count(*) from public.paw_entries where member_id = b and source = 'friend' and voided_at is null) = 1
     and (select count(*) from public.paw_entries where member_id = a and source = 'friend' and voided_at is null) = 1, 'rewards only from friends invited directly';

  -- 7 and 8. Daily job: levels end or renew after 12 months, one reminder 2 months before;
  --          promotional messages need consent, at most one a week, never at night; expiry reminders once.
  insert into public.members (member_no, qr_token, name, friend_code, privacy_consent_at, created_at, level, level_ends_at)
    values ('T-L', 'T-QR-L', 'Lia', 'TESTL1', t0, '2025-01-01', 'club', '2026-03-20') returning id into l;
  insert into public.level_progress_entries (member_id, created_at, amount, source) values (l, '2025-06-01', 250, 'purchase');
  insert into public.members (member_no, qr_token, name, friend_code, privacy_consent_at, created_at, level, level_ends_at)
    values ('T-M', 'T-QR-M', 'Mia', 'TESTM1', t0, '2025-01-01', 'club', '2026-03-20') returning id into m;
  insert into public.members (member_no, qr_token, name, friend_code, privacy_consent_at, created_at, level, level_ends_at)
    values ('T-N', 'T-QR-N', 'Nina', 'TESTN1', t0, '2025-01-01', 'club', '2026-05-10') returning id into n;
  insert into public.level_progress_entries (member_id, created_at, amount, source) values (n, '2025-12-01', 250, 'purchase');
  insert into public.members (member_no, qr_token, name, friend_code, privacy_consent_at, created_at, marketing_consent_at)
    values ('T-P', 'T-QR-P', 'Pia', 'TESTP1', t0, t0, t0) returning id into p;
  insert into public.members (member_no, qr_token, name, friend_code, privacy_consent_at, created_at)
    values ('T-Q', 'T-QR-Q', 'Quinto', 'TESTQ1', t0, t0) returning id into q;
  insert into public.members (member_no, qr_token, name, friend_code, privacy_consent_at, created_at)
    values ('T-R', 'T-QR-R', 'Rita', 'TESTR1', t0, t0) returning id into rr;
  insert into public.paw_entries (member_id, earned_at, source, expires_at) values (rr, '2025-08-05', 'wash', '2026-04-05 12:00 Europe/Rome');
  update public.offers set removed_at = now() where removed_at is null;
  insert into public.offers (title, starts_on, created_at) values ('Offerta uno', '2026-03-01', t0) returning id into o1;
  insert into public.offers (title, starts_on, created_at) values ('Offerta due', '2026-03-05', t0) returning id into o2;
  insert into public.offers (title, starts_on, created_at, audience) values ('Solo Ambassador', '2026-03-06', t0, 'ambassador') returning id into o3;

  perform app.daily_job('2026-03-20 10:00 Europe/Rome');
  assert (select level || level_ends_at::text from public.members where id = l) = 'club2027-03-20', 'level renewed: the last 12 months still earn it';
  assert (select level || coalesce(level_ends_at::text, '-') from public.members where id = m) = 'friend-', 'level ended: back to Friend';
  assert (select count(*) from public.notifications where member_id = m and type = 'level_ended') = 1, 'the member is told the level ended';
  assert (select (data->>'keep_pct')::int from public.notifications where member_id = n and type = 'level_ending') = 100, 'reminder 2 months before the level ends';
  assert (select count(*) from public.notifications where member_id = l and type = 'level_ending') = 0, 'no reminder for a level just renewed';
  assert (select ref from public.notifications where member_id = p and promo) = o2::text, 'the newest offer the member can use is sent';
  assert (select count(*) from public.notifications where member_id = q and promo) = 0, 'no promotional message without consent';
  assert (select count(*) from public.notifications where member_id = rr and type = 'paws_expiring') = 1, 'paw expiry reminder in the last 30 days';
  perform app.daily_job('2026-03-21 10:00 Europe/Rome');
  assert (select count(*) from public.notifications where member_id = n and type = 'level_ending') = 1, 'the level reminder is sent once';
  assert (select count(*) from public.notifications where member_id = rr and type = 'paws_expiring') = 1, 'the expiry reminder is sent once';
  assert (select count(*) from public.notifications where member_id = p and promo) = 1, 'weekly limit: nothing the next day';
  perform app.daily_job('2026-03-26 10:00 Europe/Rome');
  assert (select count(*) from public.notifications where member_id = p and promo) = 1, 'weekly limit: nothing after 6 days';
  perform app.daily_job('2026-03-27 10:01 Europe/Rome');
  assert (select count(*) from public.notifications where member_id = p and promo) = 2, 'a second promotional message after a week';
  assert not exists (select 1 from public.notifications where member_id = p and ref = o3::text), 'an Ambassador offer is not sent to a Friend';
  perform app.daily_job('2026-04-03 10:02 Europe/Rome');
  assert (select count(*) from public.notifications where member_id = p and promo) = 3
     and exists (select 1 from public.notifications where member_id = p and type = 'challenge'), 'then the challenge of the month';
  r := app.offers_state(p, '2026-03-20 10:00 Europe/Rome');
  assert jsonb_array_length(r) = 3 and (select (e->>'locked')::boolean from jsonb_array_elements(r) e where e->>'id' = o3::text)
     and not (select (e->>'locked')::boolean from jsonb_array_elements(r) e where e->>'id' = o1::text), 'Ambassador offer shown as locked';
  assert not app.notify(p, 'offer', 'night', '{}', '2026-05-10 23:00 Europe/Rome'), 'never at night';
  assert not app.notify(p, 'offer', 'early', '{}', '2026-05-10 07:30 Europe/Rome'), 'never early in the morning';
  assert app.notify(p, 'offer', 'noon', '{}', '2026-05-10 12:00 Europe/Rome'), 'allowed during the day';
  update public.member_prefs set expiry = false where member_id = p;
  assert not app.notify(p, 'paws_expiring', 'x', '{}', '2026-05-11 12:00 Europe/Rome'), 'a message type switched off is not sent';
  assert app.notify(p, 'order_ready', 'x', '{}', '2026-05-11 23:30 Europe/Rome'), 'order ready is always sent';
  assert (app.settings_state(p)->>'marketing')::boolean and not (app.settings_state(q)->>'marketing')::boolean, 'consents are shown to the member';

  -- 9. Rules: only the owner changes them, only sensible numbers, and they apply at once.
  failed := false;
  begin perform public.staff_rules('tok-staff'); exception when others then failed := sqlerrm = 'OWNER_ONLY'; end;
  assert failed, 'staff who are not the owner cannot open the rules';
  failed := false;
  begin perform public.staff_rules_save('tok-owner', '{"level_club_threshold": -5}'::jsonb); exception when others then failed := sqlerrm = 'BAD_RULE'; end;
  assert failed, 'a negative rule is refused';
  failed := false;
  begin perform public.staff_rules_save('tok-owner', '{"level_club_threshold": 600}'::jsonb); exception when others then failed := sqlerrm = 'BAD_RULE'; end;
  assert failed, 'Club cannot be above Ambassador';
  failed := false;
  begin perform public.staff_rules_save('tok-owner', '{"no_such_rule": 1}'::jsonb); exception when others then failed := sqlerrm = 'BAD_RULE'; end;
  assert failed, 'unknown rules are refused';
  assert (app.level_state(q, t0)->>'pct')::int = 10, 'before the change';
  r := public.staff_rules_save('tok-owner', '{"level_club_threshold": 400}'::jsonb, '{"phone": "0774 000000"}'::jsonb);
  assert (app.level_state(q, t0)->>'pct')::int = 5, 'the new threshold applies at once (20 of 400)';
  assert r->'info'->>'phone' = '0774 000000' and (app.info_state()->'rules'->>'level_club_threshold')::numeric = 400, 'contacts and terms page follow';
  assert exists (select 1 from public.audit_log where action = 'rules_changed' and staff_name = 'Test owner'), 'rule changes are logged';

  -- 10. Privacy: the export holds the member's data; deleting a member removes everything and frees the friends.
  assert (select count(*) from public.operations where member_id = a) > 0, 'member a has visits';
  delete from public.members where id = a;
  assert (select invited_by from public.members where id = b) is null and not exists (select 1 from public.referrals where friend_id = b), 'a deleted member leaves no link on the friend';
  assert not exists (select 1 from public.operations where member_id = a) and not exists (select 1 from public.point_entries where member_id = a)
     and not exists (select 1 from public.notifications where member_id = a), 'nothing of the deleted member is left';
end $$;
rollback;
select 'ALL STAGE 4 TESTS PASSED' as result;
