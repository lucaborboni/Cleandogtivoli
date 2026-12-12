-- The weekly limit counts calendar days in Tivoli, so a daily job that runs a few seconds earlier or a clock change
-- neither blocks nor allows a message by accident: after a promotional message on day D, the next is possible on D + 7.
create or replace function app.notify(p_member uuid, p_type text, p_ref text, p_data jsonb, p_now timestamptz default now(),
  p_op uuid default null) returns boolean
language plpgsql set search_path = '' as $$
declare
  pr public.member_prefs; v_consent timestamptz; v_hour int; v_n int;
  v_promo boolean := p_type in ('offer', 'challenge');
  v_cat text := case
    when p_type = 'wash_reminder' then 'wash'
    when p_type = 'food_low' then 'food'
    when p_type = 'offer' then 'offers'
    when p_type in ('paws_expiring', 'points_expiring', 'free_wash_expiring', 'package_expiring', 'level_ending') then 'expiry'
    when p_type in ('challenge', 'challenge_done', 'level_up', 'level_ended') then 'challenge'
    else 'always' end;
begin
  select * into pr from public.member_prefs where member_id = p_member;
  if found and v_cat <> 'always' then
    if (v_cat = 'wash' and not pr.wash) or (v_cat = 'food' and not pr.food) or (v_cat = 'offers' and not pr.offers)
       or (v_cat = 'expiry' and not pr.expiry) or (v_cat = 'challenge' and not pr.challenge) then
      return false;
    end if;
  end if;
  if v_promo then
    select marketing_consent_at into v_consent from public.members where id = p_member;
    if v_consent is null then return false; end if;
    v_hour := extract(hour from app.local_time(p_now))::int;
    if v_hour >= app.setting('quiet_from_hour') or v_hour < app.setting('quiet_until_hour') then return false; end if;
    if exists (select 1 from public.notifications
                where member_id = p_member and promo
                  and app.local_time(created_at)::date > app.local_time(p_now)::date - app.setting('promo_gap_days')::int) then
      return false;
    end if;
  end if;
  insert into public.notifications (member_id, type, ref, data, promo, channel, created_at, operation_id)
  values (p_member, p_type, coalesce(p_ref, ''), coalesce(p_data, '{}'::jsonb), v_promo, coalesce(pr.channel, 'app'), p_now, p_op)
  on conflict (member_id, type, ref) do nothing;
  get diagnostics v_n = row_count;
  return v_n > 0;
end $$;
