-- Staff phone notifications: a staff phone or tablet that said yes gets a notification when a new member joins,
-- also with the staff app closed or the phone locked.

create table public.staff_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  tested_at timestamptz,
  last_ok_at timestamptz
);

-- One row per thing to tell the staff. Handed to the sender once.
create table public.staff_pushes (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  member_id uuid references public.members(id) on delete cascade,
  created_at timestamptz not null default now(),
  pushed_at timestamptz
);

alter table public.staff_push_subscriptions enable row level security;
alter table public.staff_pushes enable row level security;
revoke all on public.staff_push_subscriptions, public.staff_pushes from anon, authenticated;

-- ---------------------------------------------------------------- staff app
create or replace function public.staff_push_key(p_token text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  return (select public_key from public.push_config where id = 1);
end $$;

create or replace function public.staff_push_state(p_token text, p_endpoint text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  return exists (select 1 from public.staff_push_subscriptions where endpoint = p_endpoint);
end $$;

create or replace function public.staff_push_subscribe(p_token text, p_endpoint text, p_p256dh text, p_auth text, p_ua text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  if p_endpoint is null or p_endpoint !~ '^https://[^ ]{10,1000}$' or coalesce(length(p_p256dh), 0) not between 40 and 200
     or coalesce(length(p_auth), 0) not between 10 and 100 then
    raise exception 'BAD_VALUE';
  end if;
  insert into public.staff_push_subscriptions (staff_id, endpoint, p256dh, auth, user_agent)
  values (s.id, p_endpoint, p_p256dh, p_auth, left(p_ua, 200))
  on conflict (endpoint) do update
     set staff_id = excluded.staff_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent;
  -- At most 12 staff devices in all: the oldest go.
  delete from public.staff_push_subscriptions where id not in (
    select id from public.staff_push_subscriptions order by created_at desc limit 12);
  return true;
end $$;

create or replace function public.staff_push_unsubscribe(p_token text, p_endpoint text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  delete from public.staff_push_subscriptions where endpoint = p_endpoint;
  return true;
end $$;

-- ---------------------------------------------------------------- sender function only (service role)
create or replace function public.push_take_staff(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.staff_pushes; v_who text;
begin
  update public.staff_pushes set pushed_at = now() where id = p_id and pushed_at is null returning * into e;
  if e.id is null then return null; end if;
  select m.name || coalesce(' e ' || (select d.name from public.dogs d where d.member_id = m.id order by d.created_at limit 1), '')
    into v_who from public.members m where m.id = e.member_id;
  if v_who is null then return null; end if;
  return jsonb_build_object('id', e.id, 'title', 'Nuovo iscritto al Club', 'body', v_who, 'url', '/staff/',
    'subs', coalesce((select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth))
                        from public.staff_push_subscriptions sp join public.staff st on st.id = sp.staff_id where st.active), '[]'::jsonb));
end $$;

create or replace function public.push_take_staff_test(p_endpoint text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.staff_push_subscriptions;
begin
  update public.staff_push_subscriptions set tested_at = now()
   where endpoint = p_endpoint and (tested_at is null or tested_at < now() - interval '1 minute') returning * into s;
  if s.id is null then return null; end if;
  return jsonb_build_object('id', 'staff-test', 'title', 'Notifiche staff attive',
    'body', 'Questo dispositivo riceve un avviso per ogni nuovo iscritto al Club.', 'url', '/staff/',
    'subs', jsonb_build_array(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)));
end $$;

create or replace function public.push_result(p_endpoint text, p_ok boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_ok then
    update public.push_subscriptions set last_ok_at = now() where endpoint = p_endpoint;
    update public.staff_push_subscriptions set last_ok_at = now() where endpoint = p_endpoint;
  else   -- the phone removed the permission
    delete from public.push_subscriptions where endpoint = p_endpoint;
    delete from public.staff_push_subscriptions where endpoint = p_endpoint;
  end if;
end $$;

revoke all on function public.staff_push_key(text), public.staff_push_state(text, text), public.staff_push_subscribe(text, text, text, text, text),
  public.staff_push_unsubscribe(text, text), public.push_take_staff(uuid), public.push_take_staff_test(text) from public, anon, authenticated;
grant execute on function public.staff_push_key(text), public.staff_push_state(text, text), public.staff_push_subscribe(text, text, text, text, text),
  public.staff_push_unsubscribe(text, text) to anon, authenticated;
grant execute on function public.push_take_staff(uuid), public.push_take_staff_test(text) to service_role;

-- ---------------------------------------------------------------- every new member goes to the staff phones
-- The request leaves only when the sign-up is saved, and a failure here never blocks the sign-up.
create or replace function app.member_staff_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  begin
    if exists (select 1 from public.staff_push_subscriptions) then
      insert into public.staff_pushes (kind, member_id) values ('member_joined', new.id) returning id into v_id;
      perform net.http_post(
        url := 'https://jilmvzvcrgrkzygfshew.supabase.co/functions/v1/push-send',
        body := jsonb_build_object('staff', v_id),
        headers := '{"Content-Type": "application/json"}'::jsonb,
        timeout_milliseconds := 8000);
    end if;
  exception when others then null;
  end;
  return new;
end $$;

create trigger members_staff_push after insert on public.members
  for each row execute function app.member_staff_push();

notify pgrst, 'reload schema';
