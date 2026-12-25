-- Stage 16 · Website chat without name and phone: a visitor just writes.
-- Staff answer in the chat; the visitor finds the answer in the same browser, also later.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.site_chat_send(uuid, text, text, text, text, text, text, text)'::regprocedure);
  d := replace(d, $q$    if length(v_name) < 2 or length(regexp_replace(v_phone, '\D', '', 'g')) < 6 then raise exception 'BAD_CONTACT'; end if;
$q$, '');
  execute d;
  d := pg_get_functiondef('public.push_take_staff(uuid)'::regprocedure);
  d := replace(d, $q$select c.name || ': ' ||$q$, $q$select coalesce(nullif(c.name, ''), 'Visitatore') || ': ' ||$q$);
  execute d;
end $$;
notify pgrst, 'reload schema';
