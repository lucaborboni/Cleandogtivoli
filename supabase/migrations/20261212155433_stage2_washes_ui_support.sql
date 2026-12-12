-- Stage 2, small additions for the screens:
-- the booking screen shows the wash length and prices from the settings, and staff can open a member from the agenda.

create or replace function public.club_booking_days()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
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
    'cancel_minutes', app.setting('booking_cancel_minutes'),
    'slot_minutes', app.setting('slot_minutes'),
    'prices', jsonb_build_object('small', app.setting('wash_price_small'), 'medium', app.setting('wash_price_medium'),
                                 'large', app.setting('wash_price_large')));
end $function$;

create or replace function public.staff_member(p_token text, p_member uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare s public.staff := app.staff_auth(p_token);
begin
  return app.member_state(p_member);
end $function$;

revoke all on function public.staff_member(text, uuid) from public;
grant execute on function public.staff_member(text, uuid) to anon, authenticated;

notify pgrst, 'reload schema';
