-- Clean Dog Club · tests for the welcome points of the counter sign-up.
-- Run the whole file in the Supabase SQL editor: it rolls back and leaves no data behind.
begin;
do $$
declare u uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); m uuid; r jsonb; failed boolean := false;
begin
  insert into auth.users (id, email) values (u, 'welcome-test@example.invalid'), (u2, 'welcome-test2@example.invalid');
  update public.settings set value = 25 where key = 'counter_welcome_points';
  insert into public.members (user_id, member_no, qr_token, name, friend_code, privacy_consent_at)
    values (u, 'T-W', 'T-QR-W', 'Anna Rossi', 'TESTW1', now()) returning id into m;
  insert into public.dogs (member_id, name) values (m, 'Luna');
  assert public.counter_welcome(u) = 25, '25 points';
  assert public.counter_welcome(u) = 25, 'asked again: same answer';
  r := app.member_state(m);
  assert (r->'points'->>'balance')::int = 25, 'given once only';
  assert (select expires_at > now() + interval '11 months' from public.point_entries where member_id = m), 'they expire like the others';
  assert app.member_history(m) @> '[{"kind": "points_welcome", "points": 25}]'::jsonb, 'shown in the history';
  begin perform public.counter_welcome(u2); exception when others then failed := sqlerrm = 'NOT_A_MEMBER'; end;
  assert failed, 'no card, no points';
  delete from public.point_entries where member_id = m;
  update public.settings set value = 0 where key = 'counter_welcome_points';
  assert public.counter_welcome(u) = 0 and not exists (select 1 from public.point_entries where member_id = m), '0 turns the gift off';
  assert not has_function_privilege('anon', 'public.counter_welcome(uuid)', 'execute')
     and not has_function_privilege('authenticated', 'public.counter_welcome(uuid)', 'execute'), 'members cannot call it';
end $$;
rollback;
select 'ALL STAGE 13 TESTS PASSED' as result;
