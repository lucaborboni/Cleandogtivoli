-- Clean Dog Club · Stage 4 (club), part 1: levels with percentage, friends, monthly challenge.
-- Balances are still never stored: level progress is the sum of the entries of the last 12 months.

insert into public.settings (key, value, label) values
  ('level_window_months', 12, 'Mesi di spesa che contano per il livello'),
  ('level_valid_months', 12, 'Durata di un livello (mesi)'),
  ('level_notice_months', 2, 'Avviso prima della fine del livello (mesi)'),
  ('head_start_pct', 10, 'Partenza dei nuovi soci verso Club (%)'),
  ('friend_first_wash_discount_pct', 50, 'Sconto primo lavaggio dell''amico (%)'),
  ('friend_points_euro', 2, 'Euro spesi dall''amico per 1 punto al socio'),
  ('friend_reward_months', 6, 'Mesi di punti dagli acquisti dell''amico'),
  ('friends_for_free_wash', 3, 'Amici attivi per 1 lavaggio gratis'),
  ('friends_for_club', 5, 'Amici attivi per il livello Club'),
  ('friends_for_ambassador', 10, 'Amici attivi per il livello Ambassador'),
  ('challenge_washes', 1, 'Sfida del mese: lavaggi richiesti'),
  ('challenge_purchases', 1, 'Sfida del mese: acquisti in boutique richiesti'),
  ('challenge_reward_pct', 5, 'Sfida del mese: avanzamento premio (%)'),
  ('promo_gap_days', 7, 'Giorni minimi tra due messaggi promozionali'),
  ('quiet_from_hour', 21, 'Nessun messaggio promozionale dalle ore'),
  ('quiet_until_hour', 9, 'Nessun messaggio promozionale fino alle ore'),
  ('food_notice_days', 7, 'Avviso scorta cibo (giorni prima)'),
  ('album_max_photos', 60, 'Foto massime nell''album');

-- ------------------------------------------------------------------ tables
alter table public.operations add column friend_discount numeric not null default 0;
alter table public.free_washes add column source text not null default 'paws' check (source in ('paws', 'friends'));
alter table public.members add column profiling_consent_at timestamptz;

create table public.referrals (
  friend_id uuid primary key references public.members(id) on delete cascade,
  inviter_id uuid not null references public.members(id) on delete cascade,
  joined_at timestamptz not null,
  first_wash_at timestamptz,
  first_wash_operation_id uuid references public.operations(id) on delete set null,
  reward_until timestamptz not null
);
create index referrals_inviter_idx on public.referrals (inviter_id);

create table public.friend_rewards (
  member_id uuid not null references public.members(id) on delete cascade,
  milestone text not null check (milestone in ('free_wash', 'club', 'ambassador')),
  granted_at timestamptz not null,
  operation_id uuid references public.operations(id) on delete set null,
  primary key (member_id, milestone)
);

create table public.level_changes (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  at timestamptz not null,
  from_level text not null, to_level text not null,
  from_ends date, to_ends date,
  reason text not null check (reason in ('spend', 'friends', 'renewed', 'ended')),
  operation_id uuid references public.operations(id) on delete set null,
  voided_at timestamptz
);
create index level_changes_member_idx on public.level_changes (member_id, at desc);

create table public.challenge_completions (
  member_id uuid not null references public.members(id) on delete cascade,
  month date not null,
  completed_at timestamptz not null,
  operation_id uuid references public.operations(id) on delete set null,
  primary key (member_id, month)
);

-- One row per message to a member: the notification list in the app and the log that enforces the weekly limit.
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  type text not null,
  ref text not null default '',
  data jsonb not null default '{}'::jsonb,
  promo boolean not null default false,
  channel text not null default 'app',
  created_at timestamptz not null,
  read_at timestamptz,
  operation_id uuid references public.operations(id) on delete set null,
  unique (member_id, type, ref)
);
create index notifications_member_idx on public.notifications (member_id, created_at desc);

create table public.member_prefs (
  member_id uuid primary key references public.members(id) on delete cascade,
  wash boolean not null default true,
  food boolean not null default true,
  offers boolean not null default true,
  expiry boolean not null default true,
  challenge boolean not null default true,
  channel text not null default 'app' check (channel in ('app', 'email')),
  updated_at timestamptz not null default now()
);

alter table public.members drop constraint members_invited_by_fkey;
alter table public.members add constraint members_invited_by_fkey foreign key (invited_by) references public.members(id) on delete set null;

do $$
declare t text;
begin
  foreach t in array array['referrals', 'friend_rewards', 'level_changes', 'challenge_completions', 'notifications', 'member_prefs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ------------------------------------------------------------------ new members: head start, referral, preferences
create function app.member_created() returns trigger language plpgsql set search_path = '' as $$
begin
  if app.setting('head_start_pct') > 0 then
    insert into public.level_progress_entries (member_id, created_at, amount, source)
    values (new.id, new.created_at, round(app.setting('level_club_threshold') * app.setting('head_start_pct') / 100, 2), 'head_start');
  end if;
  insert into public.member_prefs (member_id) values (new.id) on conflict do nothing;
  if new.invited_by is not null and new.invited_by <> new.id then
    insert into public.referrals (friend_id, inviter_id, joined_at, reward_until)
    values (new.id, new.invited_by, new.created_at,
            new.created_at + make_interval(months => app.setting('friend_reward_months')::int));
  end if;
  return new;
end $$;
create trigger members_created after insert on public.members for each row execute function app.member_created();

-- Members who joined before this stage get the same start.
insert into public.level_progress_entries (member_id, created_at, amount, source)
select m.id, m.created_at, round(app.setting('level_club_threshold') * app.setting('head_start_pct') / 100, 2), 'head_start'
  from public.members m
 where not exists (select 1 from public.level_progress_entries e where e.member_id = m.id and e.source = 'head_start');
insert into public.member_prefs (member_id) select id from public.members on conflict do nothing;
insert into public.referrals (friend_id, inviter_id, joined_at, reward_until)
select m.id, m.invited_by, m.created_at, m.created_at + make_interval(months => app.setting('friend_reward_months')::int)
  from public.members m where m.invited_by is not null on conflict do nothing;

-- ------------------------------------------------------------------ messages (rules: preferences, consent, weekly limit, never at night)
create function app.notify(p_member uuid, p_type text, p_ref text, p_data jsonb, p_now timestamptz default now(),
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
                  and created_at > p_now - make_interval(days => app.setting('promo_gap_days')::int)) then
      return false;
    end if;
  end if;
  insert into public.notifications (member_id, type, ref, data, promo, channel, created_at, operation_id)
  values (p_member, p_type, coalesce(p_ref, ''), coalesce(p_data, '{}'::jsonb), v_promo, coalesce(pr.channel, 'app'), p_now, p_op)
  on conflict (member_id, type, ref) do nothing;
  get diagnostics v_n = row_count;
  return v_n > 0;
end $$;

-- ------------------------------------------------------------------ levels
create function app.level_rank(p_level text) returns int language sql immutable set search_path = '' as $$
  select case p_level when 'ambassador' then 2 when 'club' then 1 else 0 end
$$;

create function app.level_spend(p_member uuid, p_now timestamptz) returns numeric language sql stable set search_path = '' as $$
  select greatest(coalesce(sum(amount), 0), 0) from public.level_progress_entries
   where member_id = p_member and voided_at is null and created_at <= p_now
     and created_at > p_now - make_interval(months => app.setting('level_window_months')::int)
$$;

-- Moves the member to the level they have earned. A level lasts 12 months; when it ends, the last 12 months decide.
-- p_min is a level given by the friends shortcut.
create function app.refresh_level(p_member uuid, p_now timestamptz default now(), p_op uuid default null, p_min text default null)
returns text language plpgsql set search_path = '' as $$
declare
  m public.members; v_spend numeric; v_earned text; v_target text; v_reason text; v_ends date;
  v_today date := app.local_time(p_now)::date;
  v_months int := app.setting('level_valid_months')::int;
begin
  select * into m from public.members where id = p_member for update;
  if not found then return null; end if;
  v_spend := app.level_spend(p_member, p_now);
  v_earned := case when v_spend >= app.setting('level_ambassador_threshold') then 'ambassador'
                   when v_spend >= app.setting('level_club_threshold') then 'club' else 'friend' end;
  v_target := case when app.level_rank(p_min) > app.level_rank(v_earned) then p_min else v_earned end;
  if m.level <> 'friend' and m.level_ends_at is not null and m.level_ends_at <= v_today then
    v_reason := case when app.level_rank(v_target) >= app.level_rank(m.level) then 'renewed' else 'ended' end;
    v_ends := case when v_target = 'friend' then null else (v_today + make_interval(months => v_months))::date end;
  elsif app.level_rank(v_target) > app.level_rank(m.level) then
    v_reason := case when app.level_rank(p_min) > app.level_rank(v_earned) then 'friends' else 'spend' end;
    v_ends := (v_today + make_interval(months => v_months))::date;
  elsif p_min is not null and p_min = m.level and m.level <> 'friend' then
    v_target := m.level; v_reason := 'friends';
    v_ends := greatest(m.level_ends_at, (v_today + make_interval(months => v_months))::date);
    if v_ends is not distinct from m.level_ends_at then return m.level; end if;
  else
    return m.level;
  end if;
  insert into public.level_changes (member_id, at, from_level, to_level, from_ends, to_ends, reason, operation_id)
  values (p_member, p_now, m.level, v_target, m.level_ends_at, v_ends, v_reason, p_op);
  update public.members set level = v_target, level_ends_at = v_ends where id = p_member;
  if app.level_rank(v_target) > app.level_rank(m.level) then
    perform app.notify(p_member, 'level_up', v_target || ':' || v_today::text,
                       jsonb_build_object('level', v_target, 'ends_on', v_ends, 'reason', v_reason), p_now, p_op);
  elsif v_reason = 'ended' then
    perform app.notify(p_member, 'level_ended', v_target || ':' || v_today::text,
                       jsonb_build_object('level', v_target, 'from', m.level), p_now, p_op);
  end if;
  return v_target;
end $$;

-- What the apps show: a percentage towards the next level, never euro amounts.
create function app.level_state(p_member uuid, p_now timestamptz default now()) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  m public.members; v_spend numeric; v_next text; v_thr numeric; v_own numeric;
  v_today date := app.local_time(p_now)::date;
begin
  select * into m from public.members where id = p_member;
  v_spend := app.level_spend(p_member, p_now);
  v_next := case m.level when 'friend' then 'club' when 'club' then 'ambassador' end;
  v_thr := case when v_next is not null then app.setting('level_' || v_next || '_threshold') end;
  v_own := case when m.level <> 'friend' then app.setting('level_' || m.level || '_threshold') end;
  return jsonb_build_object(
    'level', m.level, 'ends_on', m.level_ends_at, 'next', v_next,
    'pct', case when v_thr > 0 then least(99, floor(100 * v_spend / v_thr))::int end,
    'keep_pct', case when v_own > 0 then least(100, floor(100 * v_spend / v_own))::int end,
    'ending_soon', coalesce(m.level_ends_at <= (v_today + make_interval(months => app.setting('level_notice_months')::int))::date, false),
    'rate', app.setting('points_per_euro_' || m.level),
    'next_rate', case when v_next is not null then app.setting('points_per_euro_' || v_next) end);
end $$;

-- ------------------------------------------------------------------ friends
create function app.unlock_free_washes(p_member uuid, p_op uuid, p_now timestamptz) returns int
language plpgsql set search_path = '' as $$
declare v_need int := app.setting('paws_for_free_wash')::int; v_dog uuid; v_fw uuid; v_n int := 0;
begin
  select id into v_dog from public.dogs where member_id = p_member order by created_at limit 1;
  loop
    exit when (select count(*) from public.paw_entries
                where member_id = p_member and voided_at is null and free_wash_id is null and expires_at > p_now) < v_need;
    insert into public.free_washes (member_id, dog_id, unlocked_at, expires_at, unlocked_operation_id)
    values (p_member, v_dog, p_now, p_now + make_interval(months => app.setting('free_wash_valid_months')::int), p_op)
    returning id into v_fw;
    update public.paw_entries set free_wash_id = v_fw
     where id in (select id from public.paw_entries
                   where member_id = p_member and voided_at is null and free_wash_id is null and expires_at > p_now
                   order by expires_at, earned_at, id limit v_need);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- 3 active friends: 1 free wash. 5: Club for 12 months. 10: Ambassador for 12 months. Each is given once.
create function app.friend_milestones(p_member uuid, p_op uuid, p_now timestamptz) returns void
language plpgsql set search_path = '' as $$
declare v_active int; v_dog uuid; v_n int;
begin
  select count(*) into v_active from public.referrals where inviter_id = p_member and first_wash_at is not null;
  if v_active >= app.setting('friends_for_free_wash') then
    insert into public.friend_rewards (member_id, milestone, granted_at, operation_id)
    values (p_member, 'free_wash', p_now, p_op) on conflict do nothing;
    get diagnostics v_n = row_count;
    if v_n > 0 then
      select id into v_dog from public.dogs where member_id = p_member order by created_at limit 1;
      insert into public.free_washes (member_id, dog_id, unlocked_at, expires_at, unlocked_operation_id, source)
      values (p_member, v_dog, p_now, p_now + make_interval(months => app.setting('free_wash_valid_months')::int), p_op, 'friends');
    end if;
  end if;
  if v_active >= app.setting('friends_for_club') then
    insert into public.friend_rewards (member_id, milestone, granted_at, operation_id)
    values (p_member, 'club', p_now, p_op) on conflict do nothing;
    get diagnostics v_n = row_count;
    if v_n > 0 then perform app.refresh_level(p_member, p_now, p_op, 'club'); end if;
  end if;
  if v_active >= app.setting('friends_for_ambassador') then
    insert into public.friend_rewards (member_id, milestone, granted_at, operation_id)
    values (p_member, 'ambassador', p_now, p_op) on conflict do nothing;
    get diagnostics v_n = row_count;
    if v_n > 0 then perform app.refresh_level(p_member, p_now, p_op, 'ambassador'); end if;
  end if;
end $$;

create function app.friends_state(p_member uuid, p_now timestamptz default now()) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'code', (select friend_code from public.members where id = p_member),
    'active', (select count(*) from public.referrals where inviter_id = p_member and first_wash_at is not null),
    'joined', (select count(*) from public.referrals where inviter_id = p_member),
    'list', (select coalesce(jsonb_agg(jsonb_build_object('name', app.short_name(m.name),
                 'dog', (select name from public.dogs where member_id = m.id order by created_at limit 1),
                 'joined_at', r.joined_at, 'first_wash_at', r.first_wash_at) order by r.joined_at desc), '[]'::jsonb)
               from (select * from public.referrals where inviter_id = p_member order by joined_at desc limit 30) r
               join public.members m on m.id = r.friend_id),
    'milestones', jsonb_build_array(
       jsonb_build_object('key', 'free_wash', 'friends', app.setting('friends_for_free_wash'),
         'done', exists (select 1 from public.friend_rewards where member_id = p_member and milestone = 'free_wash')),
       jsonb_build_object('key', 'club', 'friends', app.setting('friends_for_club'),
         'done', exists (select 1 from public.friend_rewards where member_id = p_member and milestone = 'club')),
       jsonb_build_object('key', 'ambassador', 'friends', app.setting('friends_for_ambassador'),
         'done', exists (select 1 from public.friend_rewards where member_id = p_member and milestone = 'ambassador'))),
    'discount_pct', app.setting('friend_first_wash_discount_pct'),
    'points_euro', app.setting('friend_points_euro'),
    'reward_months', app.setting('friend_reward_months'),
    -- the member's own welcome offer, if a friend invited them and the first paid wash is still to come
    'welcome', (select jsonb_build_object('discount_pct', app.setting('friend_first_wash_discount_pct'),
                  'price', (select round(app.setting('wash_price_' || d.size) * (100 - app.setting('friend_first_wash_discount_pct')) / 100, 2)
                              from public.dogs d where d.member_id = p_member and d.size is not null order by d.created_at limit 1))
                  from public.referrals r where r.friend_id = p_member and r.first_wash_at is null))
$$;

-- ------------------------------------------------------------------ monthly challenge
create function app.challenge_state(p_member uuid, p_now timestamptz default now()) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_local timestamp := app.local_time(p_now);
  v_month date := date_trunc('month', v_local)::date;
  v_w int := app.setting('challenge_washes')::int; v_p int := app.setting('challenge_purchases')::int;
  v_washes int; v_purchases int; v_done timestamptz;
begin
  if v_w + v_p <= 0 then return null; end if;
  select coalesce(sum(coins + package_washes), 0), count(*) filter (where boutique_total > 0)
    into v_washes, v_purchases
    from public.operations
   where member_id = p_member and undone_at is null and created_at <= p_now
     and date_trunc('month', app.local_time(created_at))::date = v_month;
  select completed_at into v_done from public.challenge_completions where member_id = p_member and month = v_month;
  return jsonb_build_object('month', v_month, 'ends_on', (v_month + interval '1 month' - interval '1 day')::date,
    'need_washes', v_w, 'need_purchases', v_p,
    'washes', least(v_washes, v_w), 'purchases', least(v_purchases, v_p),
    'steps', v_w + v_p, 'steps_done', least(v_washes, v_w) + least(v_purchases, v_p),
    'done', v_done is not null, 'reward_pct', app.setting('challenge_reward_pct'));
end $$;

-- The reward is extra progress towards the next level: no points, no paws.
create function app.check_challenge(p_member uuid, p_op uuid, p_now timestamptz) returns boolean
language plpgsql set search_path = '' as $$
declare c jsonb := app.challenge_state(p_member, p_now); v_level text; v_thr numeric; v_n int;
begin
  if c is null or (c->>'done')::boolean or (c->>'steps_done')::int < (c->>'steps')::int then return false; end if;
  insert into public.challenge_completions (member_id, month, completed_at, operation_id)
  values (p_member, (c->>'month')::date, p_now, p_op) on conflict do nothing;
  get diagnostics v_n = row_count;
  if v_n = 0 then return false; end if;
  select level into v_level from public.members where id = p_member;
  v_thr := app.setting(case when v_level = 'friend' then 'level_club_threshold' else 'level_ambassador_threshold' end);
  insert into public.level_progress_entries (member_id, created_at, amount, source, operation_id)
  values (p_member, p_now, round(v_thr * app.setting('challenge_reward_pct') / 100, 2), 'challenge', p_op);
  perform app.notify(p_member, 'challenge_done', (c->>'month'), jsonb_build_object('reward_pct', c->'reward_pct'), p_now, p_op);
  return true;
end $$;

-- ------------------------------------------------------------------ the till visit, with the club rules on top
alter function app.confirm_operation(uuid, uuid, int, numeric, boolean, boolean, timestamptz, text, int) rename to confirm_operation_s2;

create function app.confirm_operation(p_member uuid, p_staff uuid, p_coins int, p_total numeric,
  p_apply_voucher boolean, p_use_free_wash boolean, p_now timestamptz default now(),
  p_package_type text default null, p_package_washes int default 0) returns jsonb
language plpgsql set search_path = '' as $$
declare
  r jsonb; v_op uuid; rf public.referrals; v_price numeric; v_disc numeric := 0; v_pts int := 0;
  v_before text; v_after text; v_ch boolean; v_dog uuid;
begin
  select level into v_before from public.members where id = p_member;
  r := app.confirm_operation_s2(p_member, p_staff, p_coins, p_total, p_apply_voucher, p_use_free_wash, p_now, p_package_type, p_package_washes);
  v_op := (r->>'operation_id')::uuid;

  select * into rf from public.referrals where friend_id = p_member;
  if found then
    perform 1 from public.members where id = rf.inviter_id for update;
    -- The friend's first paid wash: half price for them, 1 paw for the member who invited them.
    if rf.first_wash_at is null and coalesce(p_coins, 0) > 0 then
      select wash_price into v_price from public.operations where id = v_op;
      v_disc := round(v_price * app.setting('friend_first_wash_discount_pct') / 100, 2);
      update public.operations set friend_discount = v_disc where id = v_op;
      if v_disc > 0 then
        insert into public.level_progress_entries (member_id, created_at, amount, source, operation_id)
        values (p_member, p_now, -v_disc, 'wash', v_op);
      end if;
      update public.referrals set first_wash_at = p_now, first_wash_operation_id = v_op where friend_id = p_member;
      select id into v_dog from public.dogs where member_id = rf.inviter_id order by created_at limit 1;
      insert into public.paw_entries (member_id, dog_id, earned_at, source, expires_at, operation_id)
      values (rf.inviter_id, v_dog, p_now, 'friend', p_now + make_interval(months => app.setting('paw_expiry_months')::int), v_op);
      perform app.unlock_free_washes(rf.inviter_id, v_op, p_now);
      perform app.friend_milestones(rf.inviter_id, v_op, p_now);
      perform app.notify(rf.inviter_id, 'friend_first_wash', p_member::text,
        jsonb_build_object('name', (select app.short_name(name) from public.members where id = p_member),
                           'dog', (select name from public.dogs where member_id = p_member order by created_at limit 1)), p_now, v_op);
    end if;
    -- Boutique spend of the friend: points for the member, for the reward period.
    if coalesce(p_total, 0) > 0 and p_now <= rf.reward_until and app.setting('friend_points_euro') > 0 then
      v_pts := floor(round(p_total, 2) / app.setting('friend_points_euro'));
      if v_pts > 0 then
        insert into public.point_entries (member_id, created_at, points, source, expires_at, operation_id)
        values (rf.inviter_id, p_now, v_pts, 'friend', p_now + make_interval(months => app.setting('point_expiry_months')::int), v_op);
      end if;
    end if;
  end if;

  v_ch := app.check_challenge(p_member, v_op, p_now);
  v_after := app.refresh_level(p_member, p_now, v_op);
  return r || jsonb_build_object('friend_discount', v_disc, 'challenge_done', v_ch,
    'level_before', v_before, 'level_after', v_after, 'state', app.member_state(p_member, p_now));
end $$;

create or replace function app.undo_operation(p_op uuid, p_staff uuid, p_now timestamptz default now()) returns jsonb
language plpgsql set search_path = '' as $$
declare o public.operations; s public.staff; v_latest uuid; lc record;
begin
  select * into o from public.operations where id = p_op;
  if not found then raise exception 'OP_NOT_FOUND'; end if;
  if o.undone_at is not null then raise exception 'ALREADY_UNDONE'; end if;
  select * into s from public.staff where id = p_staff and active;
  if not found then raise exception 'STAFF_NOT_FOUND'; end if;
  perform 1 from public.members where id = o.member_id for update;
  select id into v_latest from public.operations
   where member_id = o.member_id and undone_at is null order by seq desc limit 1;
  if v_latest <> p_op then raise exception 'NOT_LATEST'; end if;

  -- Free washes unlocked by this visit go back, unless already used (possible only for the inviting member).
  update public.paw_entries set free_wash_id = null
   where free_wash_id in (select id from public.free_washes where unlocked_operation_id = p_op and used_at is null);
  update public.free_washes set voided_at = p_now where unlocked_operation_id = p_op and used_at is null;
  update public.paw_entries set voided_at = p_now where operation_id = p_op and free_wash_id is null;
  update public.free_washes set used_at = null, used_operation_id = null where used_operation_id = p_op;
  delete from public.point_allocations
   where spend_entry_id in (select id from public.point_entries where operation_id = p_op);
  update public.point_entries set voided_at = p_now where operation_id = p_op;
  update public.vouchers set confirmed_at = null, confirmed_by = null, operation_id = null,
         cancelled_at = case when requested_by = 'staff' then p_now end
   where operation_id = p_op;
  update public.level_progress_entries set voided_at = p_now where operation_id = p_op;

  update public.package_uses set voided_at = p_now where operation_id = p_op and voided_at is null;
  update public.packages set cancelled_at = null, cancelled_operation_id = null where cancelled_operation_id = p_op;
  update public.packages
     set activated_at = null, activated_by = null, activation_operation_id = null, price_paid = null,
         washes_total = null, expires_at = null, dog_id = null, size = null,
         cancelled_at = case when requested_by = 'staff' then p_now end
   where activation_operation_id = p_op;
  update public.bookings set status = 'reopened', updated_at = p_now
   where operation_id = p_op and kind = 'block' and status = 'blocked';
  update public.bookings set status = 'booked', arrived_operation_id = null, updated_at = p_now
   where arrived_operation_id = p_op and status = 'arrived';

  -- Club rules: friend rewards, challenge and level changes made by this visit go back too.
  update public.referrals set first_wash_at = null, first_wash_operation_id = null where first_wash_operation_id = p_op;
  delete from public.friend_rewards where operation_id = p_op;
  delete from public.challenge_completions where operation_id = p_op;
  for lc in select * from public.level_changes where operation_id = p_op and voided_at is null order by at desc, id loop
    update public.members set level = lc.from_level, level_ends_at = lc.from_ends where id = lc.member_id;
    update public.level_changes set voided_at = p_now where id = lc.id;
  end loop;
  delete from public.notifications where operation_id = p_op;

  update public.operations set undone_at = p_now, undone_by = p_staff, voucher_id = null where id = p_op;

  insert into public.audit_log (at, staff_id, staff_name, action, member_id, operation_id)
  values (p_now, p_staff, s.name, 'undo', o.member_id, p_op);
  return app.member_state(o.member_id, p_now);
end $$;

-- ------------------------------------------------------------------ state and history
alter function app.member_state(uuid, timestamptz) rename to member_state_s3;

create function app.member_state(p_member uuid, p_now timestamptz default now()) returns jsonb
language plpgsql stable set search_path = '' as $$
declare v jsonb := app.member_state_s3(p_member, p_now); d public.dogs;
begin
  if v is null then return null; end if;
  select * into d from public.dogs where member_id = p_member order by created_at limit 1;
  return v || jsonb_build_object(
    'dog', (v->'dog') || jsonb_build_object('breed', d.breed, 'coat', d.coat, 'birthday', d.birthday, 'rhythm_weeks', d.wash_rhythm_weeks),
    'level', app.level_state(p_member, p_now),
    'friends', app.friends_state(p_member, p_now),
    'challenge', app.challenge_state(p_member, p_now),
    'unread', (select count(*) from public.notifications where member_id = p_member and read_at is null));
end $$;

alter function app.member_history(uuid, timestamptz) rename to member_history_s2;
create function app.member_history(p_member uuid, p_now timestamptz default now()) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(e order by (e->>'at')::timestamptz desc), '[]'::jsonb)
    from (
      select e from jsonb_array_elements(app.member_history_s2(p_member, p_now)) e
      union all
      select jsonb_build_object('kind', 'level_' || c.to_level, 'at', c.at, 'paws', 0, 'points', 0)
        from public.level_changes c
       where c.member_id = p_member and c.voided_at is null and app.level_rank(c.to_level) > app.level_rank(c.from_level)
      union all
      select jsonb_build_object('kind', 'challenge_done', 'at', c.completed_at, 'paws', 0, 'points', 0)
        from public.challenge_completions c where c.member_id = p_member
    ) x
$$;

notify pgrst, 'reload schema';
