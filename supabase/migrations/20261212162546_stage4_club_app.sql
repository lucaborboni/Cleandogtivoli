-- Clean Dog Club · Stage 4 (club), part 2: notifications, offers, dog profile and album, info, privacy,
-- owner rules, daily job.

create table public.offers (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'offer' check (kind in ('offer', 'news')),
  title text not null,
  body text,
  product_id uuid references public.products(id) on delete set null,
  audience text not null default 'all' check (audience in ('all', 'club', 'ambassador')),
  starts_on date not null,
  ends_on date,
  created_at timestamptz not null default now(),
  created_by uuid references public.staff(id),
  removed_at timestamptz
);

create table public.dog_photos (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  dog_id uuid references public.dogs(id) on delete cascade,
  path text not null unique,
  caption text,
  taken_on date not null,
  created_at timestamptz not null default now()
);
create index dog_photos_member_idx on public.dog_photos (member_id, taken_on desc);

create table public.shop_info (
  key text primary key check (key in ('address', 'phone', 'maps_url', 'email')),
  value text not null default ''
);
insert into public.shop_info (key, value) values ('address', ''), ('phone', ''), ('maps_url', ''), ('email', 'cleandog.tivoli@outlook.com');

do $$
declare t text;
begin
  foreach t in array array['offers', 'dog_photos', 'shop_info'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Album photos are private: each member reads and writes only the folder named after their own login.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('album', 'album', false, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
create policy "album: read own" on storage.objects for select to authenticated
  using (bucket_id = 'album' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "album: add own" on storage.objects for insert to authenticated
  with check (bucket_id = 'album' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "album: remove own" on storage.objects for delete to authenticated
  using (bucket_id = 'album' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ------------------------------------------------------------------ offers
create function app.offers_state(p_member uuid, p_now timestamptz default now()) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'kind', o.kind, 'title', o.title, 'body', o.body,
           'audience', o.audience, 'starts_on', o.starts_on, 'ends_on', o.ends_on,
           'locked', app.level_rank(o.audience) > app.level_rank(m.level),
           'product', (select jsonb_build_object('id', p.id, 'name', p.name, 'format', p.format, 'price', p.price,
                              'ambassador_price', p.ambassador_price, 'photo', app.photo_path(p))
                         from public.products p where p.id = o.product_id and p.active and p.available))
           order by o.starts_on desc, o.created_at desc), '[]'::jsonb)
    from public.offers o, public.members m
   where m.id = p_member and o.removed_at is null
     and o.starts_on <= app.local_time(p_now)::date
     and (o.ends_on is null or o.ends_on >= app.local_time(p_now)::date)
$$;

-- ------------------------------------------------------------------ daily job: ends levels, sends the due reminders
create function app.daily_job(p_now timestamptz default now()) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_today date := app.local_time(p_now)::date;
  v_notice interval := make_interval(days => app.setting('expiry_notice_days')::int);
  v_sent int := 0; v_levels int := 0; r record;
begin
  -- levels whose 12 months are over
  for r in select id from public.members where level <> 'friend' and level_ends_at is not null and level_ends_at <= v_today loop
    perform app.refresh_level(r.id, p_now);
    v_levels := v_levels + 1;
  end loop;
  -- level ending: one reminder, 2 months before
  for r in select id, level, level_ends_at from public.members
            where level <> 'friend' and level_ends_at is not null
              and level_ends_at <= (v_today + make_interval(months => app.setting('level_notice_months')::int))::date loop
    if app.notify(r.id, 'level_ending', r.level_ends_at::text,
         jsonb_build_object('level', r.level, 'ends_on', r.level_ends_at,
                            'keep_pct', app.level_state(r.id, p_now)->'keep_pct'), p_now) then v_sent := v_sent + 1; end if;
  end loop;
  -- paws: one reminder in the last 30 days of the oldest paw
  for r in select member_id, min(expires_at) as at, count(*) as n from public.paw_entries
            where voided_at is null and free_wash_id is null and expires_at > p_now and expires_at <= p_now + v_notice
            group by member_id loop
    if app.notify(r.member_id, 'paws_expiring', app.local_time(r.at)::date::text,
         jsonb_build_object('count', r.n, 'at', r.at), p_now) then v_sent := v_sent + 1; end if;
  end loop;
  -- points
  for r in select m.id as member_id, x.at, x.points
             from public.members m
             cross join lateral (select min(l.expires_at) as at, sum(l.remaining) as points
                                   from app.point_lots(m.id, p_now) l
                                  where l.remaining > 0 and l.expires_at <= p_now + v_notice) x
            where x.points > 0 loop
    if app.notify(r.member_id, 'points_expiring', app.local_time(r.at)::date::text,
         jsonb_build_object('points', r.points, 'at', r.at), p_now) then v_sent := v_sent + 1; end if;
  end loop;
  -- free washes
  for r in select id, member_id, expires_at from public.free_washes
            where voided_at is null and used_at is null and expires_at > p_now and expires_at <= p_now + v_notice loop
    if app.notify(r.member_id, 'free_wash_expiring', r.id::text, jsonb_build_object('at', r.expires_at), p_now) then v_sent := v_sent + 1; end if;
  end loop;
  -- Illimitato packages
  for r in select id, member_id, expires_at from public.packages
            where activated_at is not null and cancelled_at is null and expires_at is not null
              and expires_at > p_now and expires_at <= p_now + v_notice loop
    if app.notify(r.member_id, 'package_expiring', r.id::text, jsonb_build_object('at', r.expires_at), p_now) then v_sent := v_sent + 1; end if;
  end loop;
  -- food running low
  for r in select f.member_id, f.opened_on, f.opened_on + round(f.weeks * 7)::int as ends_on,
                  (select name from public.products where id = f.product_id) as product,
                  (select name from public.dogs where id = f.dog_id) as dog
             from public.food_timers f
            where f.opened_on + round(f.weeks * 7)::int - v_today between -3 and app.setting('food_notice_days')::int loop
    if app.notify(r.member_id, 'food_low', r.opened_on::text,
         jsonb_build_object('ends_on', r.ends_on, 'product', r.product, 'dog', r.dog), p_now) then v_sent := v_sent + 1; end if;
  end loop;
  -- wash rhythm
  for r in select d.member_id, d.name as dog, d.wash_rhythm_weeks as weeks, app.local_time(x.last)::date as last_on
             from public.dogs d
             cross join lateral (select max(o.created_at) as last from public.operations o
                                  where o.member_id = d.member_id and o.undone_at is null
                                    and (o.coins > 0 or o.free_wash_id is not null or o.package_washes > 0)) x
            where d.wash_rhythm_weeks is not null and x.last is not null
              and app.local_time(x.last)::date + d.wash_rhythm_weeks * 7 <= v_today
              and app.local_time(x.last)::date + d.wash_rhythm_weeks * 7 > v_today - 14 loop
    if app.notify(r.member_id, 'wash_reminder', r.last_on::text,
         jsonb_build_object('dog', r.dog, 'weeks', r.weeks, 'last_on', r.last_on), p_now) then v_sent := v_sent + 1; end if;
  end loop;
  -- dog birthday
  for r in select d.member_id, d.name as dog, m.level from public.dogs d join public.members m on m.id = d.member_id
            where d.birthday is not null and to_char(d.birthday, 'MM-DD') = to_char(v_today, 'MM-DD') loop
    if app.notify(r.member_id, 'birthday', to_char(v_today, 'YYYY'),
         jsonb_build_object('dog', r.dog, 'level', r.level), p_now) then v_sent := v_sent + 1; end if;
  end loop;
  -- promotional: the newest offer the member can use, then the challenge of the month. At most one a week.
  for r in select m.id as member_id, o.id as offer_id, o.title, o.kind
             from public.members m
             cross join lateral (select o.* from public.offers o
                                  where o.removed_at is null and o.starts_on <= v_today
                                    and (o.ends_on is null or o.ends_on >= v_today)
                                    and app.level_rank(o.audience) <= app.level_rank(m.level)
                                    and not exists (select 1 from public.notifications n
                                                     where n.member_id = m.id and n.type = 'offer' and n.ref = o.id::text)
                                  order by o.starts_on desc, o.created_at desc limit 1) o loop
    if app.notify(r.member_id, 'offer', r.offer_id::text, jsonb_build_object('title', r.title, 'kind', r.kind), p_now) then v_sent := v_sent + 1; end if;
  end loop;
  if app.setting('challenge_washes') + app.setting('challenge_purchases') > 0 then
    for r in select id from public.members loop
      if app.notify(r.id, 'challenge', to_char(v_today, 'YYYY-MM'),
           jsonb_build_object('washes', app.setting('challenge_washes'), 'purchases', app.setting('challenge_purchases'),
                              'reward_pct', app.setting('challenge_reward_pct'),
                              'ends_on', (date_trunc('month', v_today) + interval '1 month' - interval '1 day')::date), p_now)
      then v_sent := v_sent + 1; end if;
    end loop;
  end if;
  return jsonb_build_object('levels_checked', v_levels, 'messages', v_sent);
end $$;

-- ------------------------------------------------------------------ customer app
create function public.club_notifications() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_member uuid := app.my_member_id();
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'type', n.type, 'data', n.data, 'at', n.created_at,
                   'unread', n.read_at is null) order by n.created_at desc), '[]'::jsonb)
            from (select * from public.notifications where member_id = v_member order by created_at desc limit 50) n);
end $$;

create function public.club_notifications_read() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_member uuid := app.my_member_id();
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  update public.notifications set read_at = now() where member_id = v_member and read_at is null;
  return app.customer_state(v_member);
end $$;

create function public.club_offers() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_member uuid := app.my_member_id();
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  return app.offers_state(v_member);
end $$;

create function app.settings_state(p_member uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('wash', p.wash, 'food', p.food, 'offers', p.offers and m.marketing_consent_at is not null,
           'expiry', p.expiry, 'challenge', p.challenge, 'channel', p.channel,
           'privacy_at', m.privacy_consent_at, 'marketing', m.marketing_consent_at is not null,
           'profiling', m.profiling_consent_at is not null, 'email', m.email, 'phone', m.phone,
           'owner_email', (select value from public.shop_info where key = 'email'),
           'promo_gap_days', app.setting('promo_gap_days'))
    from public.members m join public.member_prefs p on p.member_id = m.id where m.id = p_member
$$;

create function public.club_settings() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_member uuid := app.my_member_id();
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  return app.settings_state(v_member);
end $$;

-- One switch at a time: a message type, the channel, or a consent. Consents keep their date.
create function public.club_settings_set(p_key text, p_value text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_member uuid := app.my_member_id(); v_on boolean := p_value in ('true', '1', 'on');
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  insert into public.member_prefs (member_id) values (v_member) on conflict do nothing;
  if p_key = 'wash' then update public.member_prefs set wash = v_on, updated_at = now() where member_id = v_member;
  elsif p_key = 'food' then update public.member_prefs set food = v_on, updated_at = now() where member_id = v_member;
  elsif p_key = 'expiry' then update public.member_prefs set expiry = v_on, updated_at = now() where member_id = v_member;
  elsif p_key = 'challenge' then update public.member_prefs set challenge = v_on, updated_at = now() where member_id = v_member;
  elsif p_key in ('offers', 'marketing') then
    update public.member_prefs set offers = v_on, updated_at = now() where member_id = v_member;
    update public.members set marketing_consent_at = case when v_on then coalesce(marketing_consent_at, now()) end where id = v_member;
  elsif p_key = 'profiling' then
    update public.members set profiling_consent_at = case when v_on then coalesce(profiling_consent_at, now()) end where id = v_member;
  elsif p_key = 'channel' then
    if p_value not in ('app', 'email') then raise exception 'BAD_VALUE'; end if;
    update public.member_prefs set channel = p_value, updated_at = now() where member_id = v_member;
  else
    raise exception 'BAD_VALUE';
  end if;
  return app.settings_state(v_member);
end $$;

-- The dog's size stays with staff: it sets the wash price.
create function public.club_dog_update(p_breed text, p_coat text, p_birthday date, p_rhythm int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_member uuid := app.my_member_id();
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  if p_rhythm is not null and (p_rhythm < 1 or p_rhythm > 26) then raise exception 'BAD_VALUE'; end if;
  if p_birthday is not null and (p_birthday > current_date or p_birthday < current_date - interval '30 years') then raise exception 'BAD_VALUE'; end if;
  update public.dogs
     set breed = nullif(left(btrim(coalesce(p_breed, '')), 40), ''),
         coat = case when p_coat in ('short', 'medium', 'long', 'curly') then p_coat end,
         birthday = p_birthday, wash_rhythm_weeks = p_rhythm
   where id = (select id from public.dogs where member_id = v_member order by created_at limit 1);
  return app.customer_state(v_member);
end $$;

create function app.photos_state(p_member uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('max', app.setting('album_max_photos'),
    'photos', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'path', path, 'caption', caption, 'taken_on', taken_on)
                        order by taken_on desc, created_at desc), '[]'::jsonb)
                 from public.dog_photos where member_id = p_member))
$$;

create function public.club_photos() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_member uuid := app.my_member_id();
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  return app.photos_state(v_member);
end $$;

create function public.club_photo_add(p_path text, p_caption text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_member uuid := app.my_member_id();
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  if p_path is null or p_path !~ ('^' || auth.uid()::text || '/[A-Za-z0-9-]+\.jpg$') then raise exception 'BAD_VALUE'; end if;
  if (select count(*) from public.dog_photos where member_id = v_member) >= app.setting('album_max_photos') then
    raise exception 'ALBUM_FULL';
  end if;
  insert into public.dog_photos (member_id, dog_id, path, caption, taken_on)
  values (v_member, (select id from public.dogs where member_id = v_member order by created_at limit 1), p_path,
          nullif(left(btrim(coalesce(p_caption, '')), 60), ''), app.local_time(now())::date);
  return app.photos_state(v_member);
end $$;

create function public.club_photo_remove(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_member uuid := app.my_member_id();
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  delete from public.dog_photos where id = p_id and member_id = v_member;
  return app.photos_state(v_member);
end $$;

-- Opening hours, contacts and every rule number of the terms page, read from settings.
create function app.info_state() returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'hours', (select coalesce(jsonb_agg(jsonb_build_object('weekday', weekday, 'half', half,
                'opens', to_char(opens, 'HH24:MI'), 'closes', to_char(closes, 'HH24:MI')) order by weekday, opens), '[]'::jsonb)
                from public.opening_hours),
    'info', (select jsonb_object_agg(key, value) from public.shop_info),
    'rules', (select jsonb_object_agg(key, value) from public.settings
               where key !~ '^(staff_|order_|quiet_|album_|max_coins)'),
    'packages', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'washes', washes, 'valid_months', valid_months)
                   order by price_medium), '[]'::jsonb) from public.package_types where active),
    'updated_on', (select max(updated_at)::date from public.settings))
$$;

create function public.club_info() returns jsonb language sql stable security definer set search_path = '' as $$
  select app.info_state()
$$;

-- Privacy: the member's own data, as a file.
create function public.club_export() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_member uuid := app.my_member_id();
begin
  if v_member is null then raise exception 'NOT_A_MEMBER'; end if;
  return jsonb_build_object(
    'exported_at', now(),
    'member', (select to_jsonb(x) from (select member_no, name, email, phone, language, level, level_ends_at, friend_code,
                 privacy_consent_at, marketing_consent_at, profiling_consent_at, created_at from public.members where id = v_member) x),
    'dogs', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (select name, size, coat, breed, birthday, wash_rhythm_weeks from public.dogs where member_id = v_member) x),
    'preferences', (select to_jsonb(x) from (select wash, food, offers, expiry, challenge, channel from public.member_prefs where member_id = v_member) x),
    'visits', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]'::jsonb) from (select created_at, coins, wash_price, boutique_total, friend_discount, package_washes, undone_at is not null as undone from public.operations where member_id = v_member) x),
    'paws', (select coalesce(jsonb_agg(to_jsonb(x) order by x.earned_at), '[]'::jsonb) from (select earned_at, source, expires_at, voided_at is not null as cancelled from public.paw_entries where member_id = v_member) x),
    'points', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]'::jsonb) from (select created_at, points, source, expires_at, voided_at is not null as cancelled from public.point_entries where member_id = v_member) x),
    'vouchers', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (select requested_at, confirmed_at, cancelled_at, amount, points_cost from public.vouchers where member_id = v_member) x),
    'free_washes', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (select unlocked_at, expires_at, used_at, source from public.free_washes where member_id = v_member and voided_at is null) x),
    'level_progress', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]'::jsonb) from (select created_at, amount, source, voided_at is not null as cancelled from public.level_progress_entries where member_id = v_member) x),
    'level_changes', (select coalesce(jsonb_agg(to_jsonb(x) order by x.at), '[]'::jsonb) from (select at, from_level, to_level, to_ends, reason from public.level_changes where member_id = v_member and voided_at is null) x),
    'packages', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (select type, size, price_paid, requested_at, activated_at, expires_at, cancelled_at from public.packages where member_id = v_member) x),
    'bookings', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (select slot_date, slot_time, status, created_at from public.bookings where member_id = v_member and kind = 'booking') x),
    'orders', (select coalesce(jsonb_agg(app.order_json(o) order by o.created_at), '[]'::jsonb) from public.orders o where o.member_id = v_member),
    'food_timer', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (select opened_on, weeks from public.food_timers where member_id = v_member) x),
    'friends_invited', (select count(*) from public.referrals where inviter_id = v_member),
    'invited_by_a_friend', exists (select 1 from public.referrals where friend_id = v_member),
    'messages', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]'::jsonb) from (select created_at, type, channel, promo from public.notifications where member_id = v_member) x),
    'photos', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (select taken_on, caption from public.dog_photos where member_id = v_member) x));
end $$;

-- Privacy: delete the account. Everything of the member goes; the login goes too. It cannot be undone.
create function public.club_delete_account() returns boolean language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_member uuid := app.my_member_id();
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if v_member is not null then
    insert into public.audit_log (action, details) values ('account_deleted', jsonb_build_object('by', 'member'));
    delete from public.members where id = v_member;
  end if;
  delete from auth.users where id = v_uid;
  return true;
end $$;

-- ------------------------------------------------------------------ staff: rules (owner only), offers, contacts
create function app.owner_auth(p_token text) returns public.staff language plpgsql stable set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  if not s.is_owner then raise exception 'OWNER_ONLY'; end if;
  return s;
end $$;

create function app.rules_state() returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'rules', (select jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) order by ord, label)
                from (select s.*, coalesce(array_position(array[
                        'paws_for_free_wash', 'paw_expiry_months', 'free_wash_valid_months', 'point_expiry_months',
                        'points_per_euro_friend', 'points_per_euro_club', 'points_per_euro_ambassador',
                        'voucher_points', 'voucher_amount', 'voucher_min_spend',
                        'level_club_threshold', 'level_ambassador_threshold', 'level_valid_months', 'level_notice_months', 'head_start_pct',
                        'wash_price_small', 'wash_price_medium', 'wash_price_large',
                        'friend_first_wash_discount_pct', 'friend_points_euro', 'friend_reward_months',
                        'friends_for_free_wash', 'friends_for_club', 'friends_for_ambassador',
                        'challenge_washes', 'challenge_purchases', 'challenge_reward_pct',
                        'promo_gap_days', 'quiet_from_hour', 'quiet_until_hour', 'expiry_notice_days', 'food_notice_days',
                        'slot_minutes', 'booking_lead_minutes', 'booking_cancel_minutes', 'booking_days_ahead'], s.key), 999) as ord
                        from public.settings s where s.key !~ '^staff_') x),
    'info', (select jsonb_object_agg(key, value) from public.shop_info))
$$;

create function public.staff_rules(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.staff := app.owner_auth(p_token);
begin
  return app.rules_state();
end $$;

-- p_values: { "key": number, ... }. Only known rules, only sensible numbers. Every change is logged.
create function public.staff_rules_save(p_token text, p_values jsonb, p_info jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.owner_auth(p_token); kv record; v_new numeric; v_old numeric; v_changes jsonb := '{}'::jsonb;
begin
  for kv in select key, value from jsonb_each_text(coalesce(p_values, '{}'::jsonb)) loop
    select value into v_old from public.settings where key = kv.key and key !~ '^staff_';
    if not found then raise exception 'BAD_RULE'; end if;
    begin v_new := kv.value::numeric; exception when others then raise exception 'BAD_RULE'; end;
    if v_new < 0 or v_new > 10000 then raise exception 'BAD_RULE'; end if;
    if v_new = 0 and kv.key not in ('challenge_washes', 'challenge_purchases', 'head_start_pct', 'friend_first_wash_discount_pct',
                                    'booking_lead_minutes', 'booking_cancel_minutes', 'quiet_until_hour', 'friend_points_euro') then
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

create function app.staff_offers_state() returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'offers', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'kind', o.kind, 'title', o.title, 'body', o.body,
                 'audience', o.audience, 'starts_on', o.starts_on, 'ends_on', o.ends_on,
                 'product', (select name from public.products where id = o.product_id),
                 'ended', o.ends_on is not null and o.ends_on < app.local_time(now())::date)
                 order by o.starts_on desc, o.created_at desc), '[]'::jsonb)
                 from public.offers o
                where o.removed_at is null and (o.ends_on is null or o.ends_on >= app.local_time(now())::date - 30)),
    'products', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'format', format) order by name), '[]'::jsonb)
                   from public.products where active and available),
    'today', app.local_time(now())::date)
$$;

create function public.staff_offers(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  return app.staff_offers_state();
end $$;

create function public.staff_offer_save(p_token text, p_offer jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token); v_title text := btrim(coalesce(p_offer->>'title', ''));
  v_start date; v_end date; v_product uuid;
begin
  if length(v_title) < 3 or length(v_title) > 80 then raise exception 'OFFER_TITLE'; end if;
  begin
    v_start := coalesce(nullif(p_offer->>'starts_on', '')::date, app.local_time(now())::date);
    v_end := nullif(p_offer->>'ends_on', '')::date;
    v_product := nullif(p_offer->>'product_id', '')::uuid;
  exception when others then raise exception 'OFFER_DATES'; end;
  if v_end is not null and v_end < v_start then raise exception 'OFFER_DATES'; end if;
  insert into public.offers (kind, title, body, product_id, audience, starts_on, ends_on, created_by)
  values (case when p_offer->>'kind' = 'news' then 'news' else 'offer' end, v_title,
          nullif(left(btrim(coalesce(p_offer->>'body', '')), 300), ''), v_product,
          case when p_offer->>'audience' in ('club', 'ambassador') then p_offer->>'audience' else 'all' end,
          v_start, v_end, s.id);
  insert into public.audit_log (staff_id, staff_name, action, details) values (s.id, s.name, 'offer_added', jsonb_build_object('title', v_title));
  return app.staff_offers_state();
end $$;

create function public.staff_offer_remove(p_token text, p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  update public.offers set removed_at = now() where id = p_id and removed_at is null;
  insert into public.audit_log (staff_id, staff_name, action, details) values (s.id, s.name, 'offer_removed', jsonb_build_object('id', p_id));
  return app.staff_offers_state();
end $$;

-- An order marked as ready tells the member in the app.
create or replace function public.staff_order_set(p_token text, p_order uuid, p_status text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token); o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if p_status = 'ready' and o.status = 'sent' then
    update public.orders set status = 'ready', ready_at = now(), ready_by = s.id where id = o.id;
    perform app.notify(o.member_id, 'order_ready', o.id::text, jsonb_build_object('order_no', o.order_no, 'total', o.total), now());
  elsif p_status = 'sent' and o.status = 'ready' then
    update public.orders set status = 'sent', ready_at = null, ready_by = null where id = o.id;
    delete from public.notifications where member_id = o.member_id and type = 'order_ready' and ref = o.id::text;
  elsif p_status = 'collected' and o.status in ('sent', 'ready') then
    update public.orders set status = 'collected', collected_at = now() where id = o.id;
  elsif p_status = 'cancelled' and o.status in ('sent', 'ready') then
    update public.orders set status = 'cancelled', cancelled_at = now(), cancelled_by = 'staff' where id = o.id;
  else
    raise exception 'ORDER_NOT_OPEN';
  end if;
  insert into public.audit_log (staff_id, staff_name, action, member_id, details)
  values (s.id, s.name, 'order_' || p_status, o.member_id, jsonb_build_object('order_no', o.order_no, 'total', o.total));
  return app.staff_orders_state();
end $$;

do $$
declare f text;
begin
  foreach f in array array['club_notifications()', 'club_notifications_read()', 'club_offers()', 'club_settings()',
                           'club_settings_set(text, text)', 'club_dog_update(text, text, date, int)', 'club_photos()',
                           'club_photo_add(text, text)', 'club_photo_remove(uuid)', 'club_info()', 'club_export()',
                           'club_delete_account()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['staff_rules(text)', 'staff_rules_save(text, jsonb, jsonb)', 'staff_offers(text)',
                           'staff_offer_save(text, jsonb)', 'staff_offer_remove(text, uuid)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
