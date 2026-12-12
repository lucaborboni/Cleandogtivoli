-- The staff "recent operations" list showed the inviter's friend points added to the visiting member's points.
-- It now counts only the points of the member who made the visit.
create or replace function public.staff_recent(p_token text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare s public.staff := app.staff_auth(p_token);
begin
  return (
    select coalesce(jsonb_agg(to_jsonb(r) order by r.seq desc), '[]'::jsonb) from (
      select o.id, o.seq, o.created_at as at, o.member_id, m.name as member_name,
             (select name from public.dogs where id = o.dog_id) as dog_name,
             st.name as staff_name, o.coins, o.boutique_total,
             coalesce((select sum(points) from public.point_entries
                        where operation_id = o.id and member_id = o.member_id and points > 0), 0) as points,
             exists (select 1 from public.point_entries where operation_id = o.id and member_id = o.member_id and source = 'voucher') as voucher,
             exists (select 1 from public.free_washes where used_operation_id = o.id) or o.free_wash_id is not null as free_wash,
             o.package_washes, o.package_activated,
             o.undone_at is not null as undone,
             o.undone_at is null and o.seq = (select max(seq) from public.operations
                                               where member_id = o.member_id and undone_at is null) as can_undo
        from public.operations o
        join public.members m on m.id = o.member_id
        join public.staff st on st.id = o.staff_id
       order by o.seq desc limit 10
    ) r
  );
end $function$;
