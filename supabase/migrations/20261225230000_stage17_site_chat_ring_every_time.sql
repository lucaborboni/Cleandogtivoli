-- Stage 17 · Website chat: every visitor message rings on the staff phones (no two-minute pause).
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.site_chat_send(uuid, text, text, text, text, text, text, text)'::regprocedure);
  n := replace(d, $q$    if exists (select 1 from public.staff_push_subscriptions)
       and not exists (select 1 from public.staff_pushes where chat_id = c.id and created_at > now() - interval '2 minutes') then$q$,
    $q$    if exists (select 1 from public.staff_push_subscriptions) then$q$);
  if n = d then raise exception 'pause not found'; end if;
  execute n;
end $$;
notify pgrst, 'reload schema';
