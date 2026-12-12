-- 1. Messages to the customer for what happens at the till (visit, package, voucher, free wash, correction).
-- 2. Messages when a friend joins with a code (to the new member and to the member who invited them).
-- 3. A one-time code to log in inside the app saved on the phone's Home Screen, where the email link cannot be opened.

-- ---- 1. till messages
create or replace function app.confirm_operation(p_member uuid, p_staff uuid, p_coins int, p_total numeric,
  p_apply_voucher boolean, p_use_free_wash boolean, p_now timestamptz default now(),
  p_package_type text default null, p_package_washes int default 0) returns jsonb
language plpgsql set search_path = '' as $$
declare
  r jsonb; v_op uuid; rf public.referrals; v_price numeric; v_disc numeric := 0; v_pts int := 0;
  v_before text; v_after text; v_ch boolean; v_dog uuid; v_paws int;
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

  -- What the customer is told about this visit. The messages belong to the operation, so an undo removes them.
  select count(*) into v_paws from public.paw_entries where member_id = p_member and operation_id = v_op;
  if v_paws > 0 or coalesce((r->>'points_added')::int, 0) > 0 then
    perform app.notify(p_member, 'visit', v_op::text,
      jsonb_build_object('paws', v_paws, 'points', coalesce((r->>'points_added')::int, 0)), p_now, v_op);
  end if;
  if r->>'package_activated' is not null then
    perform app.notify(p_member, 'package_on', v_op::text, jsonb_build_object('name', r->>'package_activated'), p_now, v_op);
  end if;
  if coalesce(p_package_washes, 0) > 0 then
    perform app.notify(p_member, 'package_wash', v_op::text, jsonb_build_object('n', p_package_washes), p_now, v_op);
  end if;
  if coalesce(p_apply_voucher, false) then
    perform app.notify(p_member, 'voucher_used', v_op::text, jsonb_build_object('amount', r->'voucher_amount'), p_now, v_op);
  end if;
  if coalesce(p_use_free_wash, false) then
    perform app.notify(p_member, 'free_wash_used', v_op::text, '{}'::jsonb, p_now, v_op);
  end if;
  if coalesce((r->>'free_washes_unlocked')::int, 0) > 0 then
    perform app.notify(p_member, 'free_wash_ready', v_op::text, '{}'::jsonb, p_now, v_op);
  end if;

  v_ch := app.check_challenge(p_member, v_op, p_now);
  v_after := app.refresh_level(p_member, p_now, v_op);
  return r || jsonb_build_object('friend_discount', v_disc, 'challenge_done', v_ch,
    'level_before', v_before, 'level_after', v_after, 'state', app.member_state(p_member, p_now));
end $$;

-- A correction at the till: the visit's own messages are removed by the undo, this one tells the customer why.
create function app.operation_undone() returns trigger language plpgsql set search_path = '' as $$
begin
  perform app.notify(new.member_id, 'visit_undone', new.id::text, '{}'::jsonb, new.undone_at, null);
  return new;
end $$;
revoke all on function app.operation_undone() from public, anon, authenticated;
create trigger operations_undone after update of undone_at on public.operations
  for each row when (old.undone_at is null and new.undone_at is not null) execute function app.operation_undone();

-- ---- 2. a friend joins with a code
create or replace function public.club_signup(p_name text, p_phone text, p_dog_name text, p_friend_code text, p_language text, p_privacy boolean, p_marketing boolean)
 returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); v_email text; v_id uuid; v_inviter uuid; v_no text; v_code text; v_base text; v_try int := 0;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  v_id := app.my_member_id();
  if v_id is not null then return app.customer_state(v_id); end if;
  if not coalesce(p_privacy, false) then raise exception 'PRIVACY_REQUIRED'; end if;
  p_name := btrim(coalesce(p_name, ''));
  p_dog_name := btrim(coalesce(p_dog_name, ''));
  if length(p_name) < 2 or length(p_name) > 80 then raise exception 'NAME_REQUIRED'; end if;
  if length(p_dog_name) < 1 or length(p_dog_name) > 40 then raise exception 'DOG_REQUIRED'; end if;
  select email into v_email from auth.users where id = v_uid;
  if nullif(btrim(coalesce(p_friend_code, '')), '') is not null then
    select id into v_inviter from public.members where friend_code = upper(btrim(p_friend_code));
    if v_inviter is null then raise exception 'FRIEND_CODE_UNKNOWN'; end if;
  end if;
  loop
    v_no := 'CD-' || (10000 + floor(random() * 90000))::int::text;
    exit when not exists (select 1 from public.members where member_no = v_no);
  end loop;
  v_base := upper(left(regexp_replace(p_dog_name, '[^A-Za-z]', '', 'g'), 5));
  if v_base = '' then v_base := 'CLUB'; end if;
  loop
    v_try := v_try + 1;
    v_code := v_base || case when v_try <= 20 then lpad(floor(random() * 100)::int::text, 2, '0')
                             else lpad(floor(random() * 10000)::int::text, 4, '0') end;
    exit when not exists (select 1 from public.members where friend_code = v_code);
  end loop;
  insert into public.members (user_id, member_no, qr_token, name, email, phone, phone_norm, language, friend_code,
                              invited_by, privacy_consent_at, marketing_consent_at)
  values (v_uid, v_no, 'CDC1-' || replace(gen_random_uuid()::text, '-', ''), p_name, v_email,
          nullif(btrim(coalesce(p_phone, '')), ''),
          nullif(right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10), ''),
          case when p_language = 'en' then 'en' else 'it' end, v_code, v_inviter, now(),
          case when coalesce(p_marketing, false) then now() end)
  returning id into v_id;
  insert into public.dogs (member_id, name) values (v_id, p_dog_name);
  if v_inviter is not null then
    perform app.notify(v_id, 'friend_welcome', v_inviter::text,
      jsonb_build_object('pct', app.setting('friend_first_wash_discount_pct')), now());
    perform app.notify(v_inviter, 'friend_joined', v_id::text,
      jsonb_build_object('name', app.short_name(p_name), 'dog', p_dog_name), now());
  end if;
  return app.customer_state(v_id);
end $$;

-- ---- 3. one-time code for the app on the Home Screen
create table public.login_passes (
  member_id uuid primary key references public.members(id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.login_passes enable row level security;
revoke all on public.login_passes from anon, authenticated;

-- A logged-in member asks for a code: 6 digits, good for 10 minutes, one at a time. Only its fingerprint is kept.
create function public.club_pass_create() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := app.my_member_id(); v_code text;
begin
  if v_id is null then raise exception 'NOT_MEMBER'; end if;
  v_code := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
  insert into public.login_passes (member_id, code_hash, expires_at, attempts, created_at)
  values (v_id, encode(extensions.digest(v_code || v_id::text, 'sha256'), 'hex'), now() + interval '10 minutes', 0, now())
  on conflict (member_id) do update
    set code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, created_at = now();
  return jsonb_build_object('code', v_code, 'minutes', 10);
end $$;
revoke all on function public.club_pass_create() from public, anon;
grant execute on function public.club_pass_create() to authenticated;

-- Used only by the app-login function: checks email + code, at most 5 tries per code, and the code works once.
create function public.pass_take(p_email text, p_code text) returns text language plpgsql security definer set search_path = '' as $$
declare m record; p public.login_passes;
begin
  select id, email into m from public.members where lower(email) = lower(btrim(coalesce(p_email, ''))) limit 1;
  if not found then return null; end if;
  select * into p from public.login_passes where member_id = m.id for update;
  if not found or p.expires_at < now() or p.attempts >= 5 then return null; end if;
  if p.code_hash = encode(extensions.digest(regexp_replace(coalesce(p_code, ''), '\D', '', 'g') || m.id::text, 'sha256'), 'hex') then
    delete from public.login_passes where member_id = m.id;
    return m.email;
  end if;
  update public.login_passes set attempts = attempts + 1 where member_id = m.id;
  return null;
end $$;
revoke all on function public.pass_take(text, text) from public, anon, authenticated;
grant execute on function public.pass_take(text, text) to service_role;
