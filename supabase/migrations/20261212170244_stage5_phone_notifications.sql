-- Phone notifications (web push). A customer who taps "allow" gets every Club message on the phone as well as under the bell.
-- The message rules do not change: app.notify still decides what is created (choices, consent, weekly limit, night hours).
create extension if not exists pg_net with schema extensions;

-- One row per phone or browser that said yes.
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  tested_at timestamptz,
  last_ok_at timestamptz
);
create index push_subscriptions_member on public.push_subscriptions (member_id);

-- The key pair that signs the notifications. The sender function creates it once; the private half never leaves the database.
create table public.push_config (
  id int primary key check (id = 1),
  public_key text,
  private_key text,
  site_url text not null default 'https://club.cleandogtivoli.com',
  contact text not null default 'mailto:cleandog.tivoli@outlook.com'
);
insert into public.push_config (id) values (1);

alter table public.push_subscriptions enable row level security;
alter table public.push_config enable row level security;
revoke all on public.push_subscriptions, public.push_config from anon, authenticated;

alter table public.notifications add column pushed_at timestamptz;

-- ---------------------------------------------------------------- customer app
create or replace function public.club_push_key() returns text
language sql stable security definer set search_path = '' as $$
  select public_key from public.push_config where id = 1 and auth.uid() is not null
$$;

create or replace function public.club_push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_ua text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare m uuid;
begin
  select id into m from public.members where user_id = auth.uid();
  if m is null then raise exception 'NOT_A_MEMBER'; end if;
  if p_endpoint is null or p_endpoint !~ '^https://[^ ]{10,1000}$' or coalesce(length(p_p256dh), 0) not between 40 and 200
     or coalesce(length(p_auth), 0) not between 10 and 100 then
    raise exception 'BAD_VALUE';
  end if;
  insert into public.push_subscriptions (member_id, endpoint, p256dh, auth, user_agent)
  values (m, p_endpoint, p_p256dh, p_auth, left(p_ua, 200))
  on conflict (endpoint) do update
     set member_id = excluded.member_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent,
         tested_at = case when public.push_subscriptions.member_id = excluded.member_id then public.push_subscriptions.tested_at end;
  -- At most 8 devices per member: the oldest go.
  delete from public.push_subscriptions where member_id = m and id not in (
    select id from public.push_subscriptions where member_id = m order by created_at desc limit 8);
  return true;
end $$;

create or replace function public.club_push_unsubscribe(p_endpoint text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from public.push_subscriptions s using public.members m
   where s.endpoint = p_endpoint and m.id = s.member_id and m.user_id = auth.uid();
  return true;
end $$;

-- ---------------------------------------------------------------- sender function only (service role)
create or replace function public.push_config_get() returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(c) from public.push_config c where id = 1
$$;

create or replace function public.push_config_set(p_public text, p_private text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  update public.push_config set public_key = p_public, private_key = p_private where id = 1 and public_key is null;
  return (select to_jsonb(c) from public.push_config c where id = 1);
end $$;

-- A notification is handed out once: the first call marks it as sent.
create or replace function public.push_take(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n public.notifications;
begin
  update public.notifications set pushed_at = now() where id = p_id and pushed_at is null returning * into n;
  if n.id is null then return null; end if;
  return jsonb_build_object('type', n.type, 'data', n.data, 'id', n.id,
    'language', (select language from public.members where id = n.member_id),
    'subs', coalesce((select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth))
                        from public.push_subscriptions where member_id = n.member_id), '[]'::jsonb));
end $$;

-- The "it works" notification right after the customer says yes: once per device.
create or replace function public.push_take_test(p_endpoint text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.push_subscriptions;
begin
  update public.push_subscriptions set tested_at = now()
   where endpoint = p_endpoint and tested_at is null and created_at > now() - interval '1 day' returning * into s;
  if s.id is null then return null; end if;
  return jsonb_build_object('type', 'push_test', 'data', '{}'::jsonb,
    'language', (select language from public.members where id = s.member_id),
    'subs', jsonb_build_array(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)));
end $$;

create or replace function public.push_result(p_endpoint text, p_ok boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_ok then update public.push_subscriptions set last_ok_at = now() where endpoint = p_endpoint;
  else delete from public.push_subscriptions where endpoint = p_endpoint;   -- the phone removed the permission
  end if;
end $$;

revoke all on function public.club_push_key(), public.club_push_subscribe(text, text, text, text), public.club_push_unsubscribe(text),
  public.push_config_get(), public.push_config_set(text, text), public.push_take(uuid), public.push_take_test(text),
  public.push_result(text, boolean) from public, anon, authenticated;
grant execute on function public.club_push_key(), public.club_push_subscribe(text, text, text, text), public.club_push_unsubscribe(text) to authenticated;
grant execute on function public.push_config_get(), public.push_config_set(text, text), public.push_take(uuid), public.push_take_test(text),
  public.push_result(text, boolean) to service_role;

-- ---------------------------------------------------------------- every new message goes to the member's phones
-- The request leaves only when the transaction is saved, and a failure here never blocks the message itself.
create or replace function app.notification_push() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.push_subscriptions where member_id = new.member_id) then
    begin
      perform net.http_post(
        url := 'https://jilmvzvcrgrkzygfshew.supabase.co/functions/v1/push-send',
        body := jsonb_build_object('id', new.id),
        headers := '{"Content-Type": "application/json"}'::jsonb,
        timeout_milliseconds := 8000);
    exception when others then null;
    end;
  end if;
  return new;
end $$;

create trigger notifications_push after insert on public.notifications
  for each row execute function app.notification_push();
