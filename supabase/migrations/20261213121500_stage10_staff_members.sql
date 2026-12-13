-- Staff: list of club members, and a signal when new members join.
-- The list is for the staff app only (shift token). It shows who joined, their dog, and the wash package if one is active or requested.

create or replace function public.staff_members(p_token text)
 returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare s public.staff := app.staff_auth(p_token);
        v_now timestamptz := now();
begin
  return jsonb_build_object(
    'now', v_now,
    'members', (select coalesce(jsonb_agg(x.j order by x.joined desc), '[]'::jsonb) from (
      select m.created_at as joined, jsonb_build_object(
        'id', m.id, 'no', m.member_no, 'name', m.name, 'phone', m.phone, 'level', m.level, 'joined_at', m.created_at,
        'dog', d.name, 'dog_size', d.size,
        'paws', (select count(*) from public.paw_entries pe where pe.member_id = m.id and pe.voided_at is null and pe.free_wash_id is null and pe.expires_at > v_now),
        'points', (select coalesce(sum(l.remaining), 0) from app.point_lots(m.id, v_now) l),
        'package', (select jsonb_build_object('name', pt.name, 'washes_total', ap.washes_total, 'expires_at', ap.expires_at,
                      'washes_left', case when ap.washes_total is null then null
                        else ap.washes_total - (select count(*) from public.package_uses u where u.package_id = ap.id and u.voided_at is null) end)
                    from app.active_package(m.id, v_now) ap join public.package_types pt on pt.type = ap.type where ap.id is not null),
        'package_request', (select pt.name from public.packages p join public.package_types pt on pt.type = p.type
                             where p.member_id = m.id and p.activated_at is null and p.cancelled_at is null order by p.requested_at desc limit 1)
      ) as j
      from public.members m
      left join lateral (select dg.name, dg.size from public.dogs dg where dg.member_id = m.id order by dg.created_at limit 1) d on true
    ) x));
end $function$;

-- The pulse now also says how many members joined after the moment this device last opened the list.
drop function if exists public.staff_pulse(text, timestamp with time zone);
create or replace function public.staff_pulse(p_token text, p_since timestamp with time zone, p_members_seen timestamp with time zone default null)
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
    'orders_open', (select count(*) from public.orders where status = 'sent'),
    'members_new', (select count(*) from public.members m where p_members_seen is null or m.created_at > p_members_seen),
    'member_last', (select m.name || coalesce(' e ' || (select dg.name from public.dogs dg where dg.member_id = m.id order by dg.created_at limit 1), '')
                      from public.members m where p_members_seen is null or m.created_at > p_members_seen order by m.created_at desc limit 1));
end $function$;

revoke all on function public.staff_members(text) from public;
grant execute on function public.staff_members(text) to anon, authenticated;
revoke all on function public.staff_pulse(text, timestamp with time zone, timestamp with time zone) from public;
grant execute on function public.staff_pulse(text, timestamp with time zone, timestamp with time zone) to anon, authenticated;
notify pgrst, 'reload schema';
