-- Staff app: the bookings of a whole week in one call, and the list of the products in the shop.

-- Seven days from p_from (default: the Monday of the current week in Tivoli). Each day is the same as staff_agenda gives.
create function public.staff_agenda_week(p_token text, p_from date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token); v_today date := app.local_time(now())::date; v_from date;
begin
  v_from := coalesce(p_from, date_trunc('week', v_today::timestamp)::date);
  return jsonb_build_object(
    'from', v_from, 'today', v_today,
    'this_week', v_from = date_trunc('week', v_today::timestamp)::date,
    'days', (select jsonb_agg(app.agenda(d::date, now()) order by d)
               from generate_series(v_from::timestamp, (v_from + 6)::timestamp, interval '1 day') d));
end $$;

-- Every product in the shop, hidden ones included, in the order the customer sees them.
create function public.staff_products(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'brand', p.brand,
                   'category', p.category, 'format', p.format, 'price', p.price, 'ambassador_price', p.ambassador_price,
                   'available', p.available, 'photo', app.photo_path(p))
                   order by array_position(array['Cibo', 'Snack', 'Masticativi', 'Cosmesi', 'Integratori', 'Accessori', 'Cura'], p.category),
                            p.brand nulls last, p.name, p.format), '[]'::jsonb)
            from public.products p where p.active);
end $$;

revoke all on function public.staff_agenda_week(text, date) from public;
grant execute on function public.staff_agenda_week(text, date) to anon, authenticated;
revoke all on function public.staff_products(text) from public;
grant execute on function public.staff_products(text) to anon, authenticated;
notify pgrst, 'reload schema';
