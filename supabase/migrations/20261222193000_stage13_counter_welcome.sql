-- Welcome gift for who signs up on the tablet at the counter: 25 points, once per member.
-- The number is a rule like the others: the owner changes it in the staff app ("Regole"); 0 turns the gift off.
insert into public.settings (key, value, label) values
  ('counter_welcome_points', 25, 'Punti di benvenuto per chi si iscrive al banco');

alter table public.point_entries drop constraint point_entries_source_check;
alter table public.point_entries add constraint point_entries_source_check
  check (source in ('purchase', 'friend', 'voucher', 'correction', 'welcome'));
create unique index point_entries_one_welcome on public.point_entries (member_id) where source = 'welcome';

-- Used only by the app-pass function, right after it has created the card. Returns the points given.
create function public.counter_welcome(p_user uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare v_member uuid; v_points int := coalesce(app.setting('counter_welcome_points'), 0)::int;
begin
  select id into v_member from public.members where user_id = p_user;
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  if v_points > 0 then
    insert into public.point_entries (member_id, created_at, points, source, expires_at)
    values (v_member, now(), v_points, 'welcome', now() + make_interval(months => app.setting('point_expiry_months')::int))
    on conflict do nothing;
  end if;
  return coalesce((select points from public.point_entries where member_id = v_member and source = 'welcome'), 0);
end $$;
revoke all on function public.counter_welcome(uuid) from public, anon, authenticated;
grant execute on function public.counter_welcome(uuid) to service_role;

-- Same function as before; the only change is that the welcome points may be 0.
create or replace function public.staff_rules_save(p_token text, p_values jsonb, p_info jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.owner_auth(p_token); kv record; v_new numeric; v_old numeric; v_changes jsonb := '{}'::jsonb;
begin
  for kv in select key, value from jsonb_each_text(coalesce(p_values, '{}'::jsonb)) loop
    select value into v_old from public.settings where key = kv.key and key !~ '^staff_';
    if not found then raise exception 'BAD_RULE'; end if;
    begin v_new := kv.value::numeric; exception when others then raise exception 'BAD_RULE'; end;
    if v_new < 0 or v_new > 10000 then raise exception 'BAD_RULE'; end if;
    if v_new = 0 and kv.key not in ('challenge_washes', 'challenge_purchases', 'head_start_pct', 'friend_first_wash_discount_pct',
                                    'booking_lead_minutes', 'booking_cancel_minutes', 'quiet_until_hour', 'friend_points_euro', 'counter_welcome_points') then
      raise exception 'BAD_RULE';
    end if;
    if kv.key ~ '_pct$' and v_new > 100 then raise exception 'BAD_RULE'; end if;
    if kv.key ~ '_hour$' and v_new > 24 then raise exception 'BAD_RULE'; end if;
    if kv.key = 'slot_minutes' and v_new not in (15, 20, 30, 45, 60) then raise exception 'BAD_RULE'; end if;
    if v_new is distinct from v_old then
      update public.settings set value = v_new, updated_at = now() where key = kv.key;
      v_changes := v_changes || jsonb_build_object(kv.key, jsonb_build_array(v_old, v_new));
    end if;
  end loop;
  if (select value from public.settings where key = 'level_ambassador_threshold')
     <= (select value from public.settings where key = 'level_club_threshold') then
    raise exception 'BAD_RULE';
  end if;
  if p_info is not null then
    update public.shop_info i set value = left(btrim(coalesce(p_info->>i.key, i.value)), 200) where p_info ? i.key;
    if (select value from public.shop_info where key = 'maps_url') !~ '^(https://.+)?$' then raise exception 'BAD_RULE'; end if;
  end if;
  if v_changes <> '{}'::jsonb or p_info is not null then
    insert into public.audit_log (staff_id, staff_name, action, details)
    values (s.id, s.name, 'rules_changed', jsonb_build_object('rules', v_changes, 'contacts', p_info is not null));
  end if;
  return app.rules_state();
end $$;
notify pgrst, 'reload schema';
