-- The one-time code for the Home Screen app is gone. Run this only after the new site is live,
-- then delete the app-login edge function: the old pages still use both.
drop function public.club_pass_create();
drop function public.pass_take(text, text);
drop table public.login_passes;
notify pgrst, 'reload schema';
