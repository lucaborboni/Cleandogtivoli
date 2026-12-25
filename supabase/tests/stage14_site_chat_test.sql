-- Clean Dog · tests for the website chat.
-- Run the whole file in the Supabase SQL editor: it rolls back and leaves no data behind (and no phone rings).
begin;
do $$
declare r jsonb; c uuid; sec text := 'secret-secret-secret-secret-1234'; failed boolean; st uuid; l jsonb; pid uuid;
begin
  select id into st from public.staff where active limit 1;
  insert into public.staff_sessions (staff_id, token_hash, expires_at) values (st, app.hash_token('tok-chat-test'), now() + interval '1 hour');
  failed := false; begin perform public.site_chat_send(null, sec, 'ciao', 'A', '1'); exception when others then failed := sqlerrm = 'BAD_CONTACT'; end;
  assert failed, 'name and phone needed';
  r := public.site_chat_send(null, sec, '  Avete posto sabato?  ', 'Anna Rossi', '333 111 2222', 'it', '/dove-siamo', 'instagram / bio');
  c := (r->>'chat')::uuid;
  assert r->'message'->>'body' = 'Avete posto sabato?', 'trimmed';
  failed := false; begin perform public.site_chat_read(c, 'wrong-secret-wrong-secret-xx', 0); exception when others then failed := sqlerrm = 'CHAT_NOT_FOUND'; end;
  assert failed, 'another browser cannot read it';
  failed := false; begin perform public.staff_site_chats('nope'); exception when others then failed := sqlerrm = 'SESSION_EXPIRED'; end;
  assert failed, 'staff list needs a shift';
  l := public.staff_site_chats('tok-chat-test');
  assert (select (x->>'unread')::int from jsonb_array_elements(l->'chats') x where x->>'id' = c::text) = 1, 'one unread';
  r := public.staff_site_chat('tok-chat-test', c);
  assert jsonb_array_length(r->'messages') = 1 and r->>'phone' = '333 111 2222', 'staff sees it';
  l := public.staff_site_chats('tok-chat-test');
  assert (select (x->>'unread')::int from jsonb_array_elements(l->'chats') x where x->>'id' = c::text) = 0, 'read now';
  perform public.staff_site_chat_reply('tok-chat-test', c, 'Sì, alle 10 va bene?');
  r := public.site_chat_read(c, sec, 0);
  assert jsonb_array_length(r) = 2 and (r->1->>'staff')::boolean, 'visitor gets the reply';
  perform public.staff_site_chat_close('tok-chat-test', c);
  perform public.site_chat_send(c, sec, 'Perfetto');
  assert (select closed_at is null from public.site_chats where id = c), 'a new message reopens it';
  select id into pid from public.staff_pushes where chat_id = c order by created_at desc limit 1;
  assert pid is not null and (select count(*) from public.staff_pushes where chat_id = c) = 2, 'every message rings';
  r := public.push_take_staff(pid);
  assert r->>'title' = 'Messaggio dal sito' and r->>'body' like 'Anna Rossi: %' and r->>'url' = '/staff/messaggi.html', 'phone text';
  assert not has_table_privilege('anon', 'public.site_chats', 'select') and not has_table_privilege('anon', 'public.site_chat_messages', 'select'), 'tables closed';
  perform public.staff_site_chat_delete('tok-chat-test', c);
  assert not exists (select 1 from public.site_chat_messages where chat_id = c), 'deleted with its messages';
end $$;
rollback;
