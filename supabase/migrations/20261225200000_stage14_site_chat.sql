-- Stage 14 · Website chat.
-- A visitor of the public site writes in the chat; the message lands here with a name and a phone number.
-- Staff read and answer from the "Messaggi" page of the staff app, with the shift token.
-- The visitor's browser keeps a secret for its own conversation and can read only that one.

create table public.site_chats (
  id uuid primary key default gen_random_uuid(),
  secret_hash text not null,
  name text not null default '',
  phone text not null default '',
  lang text not null default 'it',
  page text not null default '',
  source text not null default '',
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  staff_seen_id bigint not null default 0,
  closed_at timestamptz,
  closed_by text
);
create index site_chats_last_idx on public.site_chats (last_at desc);

create table public.site_chat_messages (
  id bigint generated always as identity primary key,
  chat_id uuid not null references public.site_chats(id) on delete cascade,
  from_staff boolean not null,
  staff_name text,
  body text not null,
  created_at timestamptz not null default now()
);
create index site_chat_messages_chat_idx on public.site_chat_messages (chat_id, id);

alter table public.staff_pushes add column chat_id uuid references public.site_chats(id) on delete cascade;

alter table public.site_chats enable row level security;
alter table public.site_chat_messages enable row level security;
revoke all on table public.site_chats from anon, authenticated;
revoke all on table public.site_chat_messages from anon, authenticated;

create function app.chat_text(p text, p_max int) returns text language sql immutable set search_path = '' as $$
  select left(btrim(regexp_replace(coalesce(p, ''), '[ \t]+', ' ', 'g')), p_max)
$$;

create function app.chat_msg_json(m public.site_chat_messages) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'staff', m.from_staff, 'who', m.staff_name, 'body', m.body, 'at', m.created_at)
$$;

-- The visitor's conversation, checked against the secret kept in the browser. Raises CHAT_NOT_FOUND otherwise.
create function app.chat_auth(p_chat uuid, p_secret text) returns public.site_chats
language plpgsql stable set search_path = '' as $$
declare c public.site_chats;
begin
  select * into c from public.site_chats where id = p_chat and secret_hash = app.hash_token(coalesce(p_secret, ''));
  if not found then raise exception 'CHAT_NOT_FOUND'; end if;
  return c;
end $$;

-- ---------------------------------------------------------------- public site
-- Sends one message. Without p_chat it opens a conversation: name and phone are needed then.
create function public.site_chat_send(p_chat uuid, p_secret text, p_body text, p_name text default null, p_phone text default null,
                                      p_lang text default null, p_page text default null, p_source text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.site_chats; m public.site_chat_messages; v_body text := left(btrim(coalesce(p_body, '')), 800);
        v_name text := app.chat_text(p_name, 80); v_phone text := app.chat_text(p_phone, 30); v_push uuid;
begin
  if length(v_body) < 1 then raise exception 'BAD_MESSAGE'; end if;
  if p_chat is null then
    if length(coalesce(p_secret, '')) < 24 or length(p_secret) > 120 then raise exception 'BAD_MESSAGE'; end if;
    if length(v_name) < 2 or length(regexp_replace(v_phone, '\D', '', 'g')) < 6 then raise exception 'BAD_CONTACT'; end if;
    if (select count(*) from public.site_chats where created_at > now() - interval '1 hour') >= 40 then raise exception 'BUSY'; end if;
    insert into public.site_chats (secret_hash, name, phone, lang, page, source)
    values (app.hash_token(p_secret), v_name, v_phone, left(coalesce(nullif(btrim(p_lang), ''), 'it'), 5),
            app.chat_text(p_page, 200), app.chat_text(p_source, 200))
    returning * into c;
  else
    c := app.chat_auth(p_chat, p_secret);
    if (select count(*) from public.site_chat_messages where chat_id = c.id and not from_staff and created_at > now() - interval '10 minutes') >= 10
       or (select count(*) from public.site_chat_messages where chat_id = c.id and not from_staff) >= 200 then
      raise exception 'SLOW_DOWN';
    end if;
  end if;
  insert into public.site_chat_messages (chat_id, from_staff, body) values (c.id, false, v_body) returning * into m;
  update public.site_chats set last_at = now(), closed_at = null, closed_by = null where id = c.id;
  -- Tell the staff phones, at most once every two minutes per conversation. A failure here never blocks the message.
  begin
    if exists (select 1 from public.staff_push_subscriptions)
       and not exists (select 1 from public.staff_pushes where chat_id = c.id and created_at > now() - interval '2 minutes') then
      insert into public.staff_pushes (kind, chat_id) values ('site_chat', c.id) returning id into v_push;
      perform net.http_post(
        url := 'https://jilmvzvcrgrkzygfshew.supabase.co/functions/v1/push-send',
        body := jsonb_build_object('staff', v_push),
        headers := '{"Content-Type": "application/json"}'::jsonb,
        timeout_milliseconds := 8000);
    end if;
  exception when others then null;
  end;
  return jsonb_build_object('chat', c.id, 'message', app.chat_msg_json(m));
end $$;

-- The messages of the visitor's own conversation after a given one.
create function public.site_chat_read(p_chat uuid, p_secret text, p_after bigint default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.site_chats := app.chat_auth(p_chat, p_secret);
begin
  return (select coalesce(jsonb_agg(app.chat_msg_json(m) order by m.id), '[]'::jsonb)
            from public.site_chat_messages m where m.chat_id = c.id and m.id > coalesce(p_after, 0));
end $$;

-- ---------------------------------------------------------------- staff app
-- The list of conversations, newest first. Conversations untouched for 90 days are removed here.
create function public.staff_site_chats(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  delete from public.site_chats where last_at < now() - interval '90 days';
  return jsonb_build_object('staff', s.name, 'chats', (
    select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'lang', c.lang, 'page', c.page, 'source', c.source,
        'created_at', c.created_at, 'last_at', c.last_at, 'closed', c.closed_at is not null,
        'unread', (select count(*) from public.site_chat_messages m where m.chat_id = c.id and not m.from_staff and m.id > c.staff_seen_id),
        'last', (select jsonb_build_object('staff', m.from_staff, 'body', left(m.body, 140)) from public.site_chat_messages m
                  where m.chat_id = c.id order by m.id desc limit 1)) order by c.last_at desc), '[]'::jsonb)
      from public.site_chats c));
end $$;

-- One conversation with all its messages. Opening it marks it as read.
create function public.staff_site_chat(p_token text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token); c public.site_chats;
begin
  update public.site_chats set staff_seen_id = coalesce((select max(id) from public.site_chat_messages where chat_id = p_id), 0)
   where id = p_id returning * into c;
  if not found then raise exception 'CHAT_NOT_FOUND'; end if;
  return jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'lang', c.lang, 'page', c.page, 'source', c.source,
    'created_at', c.created_at, 'closed', c.closed_at is not null,
    'messages', (select coalesce(jsonb_agg(app.chat_msg_json(m) order by m.id), '[]'::jsonb) from public.site_chat_messages m where m.chat_id = c.id));
end $$;

create function public.staff_site_chat_reply(p_token text, p_id uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token); m public.site_chat_messages; v_body text := left(btrim(coalesce(p_body, '')), 800);
begin
  if length(v_body) < 1 then raise exception 'BAD_MESSAGE'; end if;
  if not exists (select 1 from public.site_chats where id = p_id) then raise exception 'CHAT_NOT_FOUND'; end if;
  insert into public.site_chat_messages (chat_id, from_staff, staff_name, body) values (p_id, true, s.name, v_body) returning * into m;
  update public.site_chats set last_at = now(), staff_seen_id = m.id where id = p_id;
  insert into public.audit_log (staff_id, staff_name, action, details)
  values (s.id, s.name, 'site_chat_reply', jsonb_build_object('chat', p_id, 'message', m.id));
  return app.chat_msg_json(m);
end $$;

-- Marks a conversation as done (or open again). A new message from the visitor opens it again.
create function public.staff_site_chat_close(p_token text, p_id uuid, p_closed boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  update public.site_chats set closed_at = case when p_closed then now() end, closed_by = case when p_closed then s.name end where id = p_id;
  if not found then raise exception 'CHAT_NOT_FOUND'; end if;
end $$;

-- Removes a conversation and its messages for good, for example when the visitor asks for it.
create function public.staff_site_chat_delete(p_token text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  delete from public.site_chats where id = p_id;
  if not found then raise exception 'CHAT_NOT_FOUND'; end if;
  insert into public.audit_log (staff_id, staff_name, action, details)
  values (s.id, s.name, 'site_chat_deleted', jsonb_build_object('chat', p_id));
end $$;

-- ---------------------------------------------------------------- staff phones: also a website message
create or replace function public.push_take_staff(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.staff_pushes; v_who text; v_title text := 'Nuovo iscritto al Club'; v_url text := '/staff/';
begin
  update public.staff_pushes set pushed_at = now() where id = p_id and pushed_at is null returning * into e;
  if e.id is null then return null; end if;
  if e.kind = 'site_chat' then
    select c.name || ': ' || coalesce((select left(m.body, 120) from public.site_chat_messages m
                                        where m.chat_id = c.id and not m.from_staff order by m.id desc limit 1), '')
      into v_who from public.site_chats c where c.id = e.chat_id;
    v_title := 'Messaggio dal sito'; v_url := '/staff/messaggi.html';
  else
    select m.name || coalesce(' e ' || (select d.name from public.dogs d where d.member_id = m.id order by d.created_at limit 1), '')
      into v_who from public.members m where m.id = e.member_id;
  end if;
  if v_who is null then return null; end if;
  return jsonb_build_object('id', e.id, 'title', v_title, 'body', v_who, 'url', v_url,
    'subs', coalesce((select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth))
                        from public.staff_push_subscriptions sp join public.staff st on st.id = sp.staff_id where st.active), '[]'::jsonb));
end $$;

revoke all on function public.site_chat_send(uuid, text, text, text, text, text, text, text), public.site_chat_read(uuid, text, bigint),
  public.staff_site_chats(text), public.staff_site_chat(text, uuid), public.staff_site_chat_reply(text, uuid, text),
  public.staff_site_chat_close(text, uuid, boolean), public.staff_site_chat_delete(text, uuid) from public, anon, authenticated;
grant execute on function public.site_chat_send(uuid, text, text, text, text, text, text, text), public.site_chat_read(uuid, text, bigint),
  public.staff_site_chats(text), public.staff_site_chat(text, uuid), public.staff_site_chat_reply(text, uuid, text),
  public.staff_site_chat_close(text, uuid, boolean), public.staff_site_chat_delete(text, uuid) to anon, authenticated;

notify pgrst, 'reload schema';
