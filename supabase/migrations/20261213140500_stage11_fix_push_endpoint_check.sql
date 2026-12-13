-- The check on a phone's notification address used a pattern the database refuses ({10,1000} is over its limit of 255),
-- so saving a phone always failed, for customers (since stage 5) and for staff. Same rule, written in a way that works.
do $$
declare f regprocedure; src text;
begin
  foreach f in array array['public.club_push_subscribe(text, text, text, text)'::regprocedure,
                           'public.staff_push_subscribe(text, text, text, text, text)'::regprocedure] loop
    src := pg_get_functiondef(f);
    if position('p_endpoint !~ ''^https://[^ ]{10,1000}$''' in src) = 0 then raise exception 'pattern not found in %', f; end if;
    execute replace(src, 'p_endpoint !~ ''^https://[^ ]{10,1000}$''', 'p_endpoint !~ ''^https://[^ ]+$'' or length(p_endpoint) not between 18 and 1008');
  end loop;
end $$;
notify pgrst, 'reload schema';
