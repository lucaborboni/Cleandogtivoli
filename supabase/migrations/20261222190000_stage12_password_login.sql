-- Customers log in with email and password: no more codes.
-- Used only by the app-join function: at most 60 new logins in an hour, so a script cannot fill the database.
create function public.join_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select count(*) < 60 from auth.users where created_at > now() - interval '1 hour'
$$;
revoke all on function public.join_allowed() from public, anon, authenticated;
grant execute on function public.join_allowed() to service_role;
notify pgrst, 'reload schema';
