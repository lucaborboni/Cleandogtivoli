-- Clean Dog Club · Stage 4, part 3: the daily job runs every morning (09:00 UTC = 10:00 or 11:00 in Tivoli, never at night).
create extension if not exists pg_cron;
select cron.schedule('club-daily-job', '0 9 * * *', $$select app.daily_job()$$);

-- The terms page (hours, contacts, rule numbers) is public: it can be read before signing up.
grant execute on function public.club_info() to anon;
notify pgrst, 'reload schema';
