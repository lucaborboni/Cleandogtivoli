-- Stage 18 · A phone says what it did with a notification: received it, showed it, or failed.
-- Only for finding delivery problems. Rows older than 14 days are removed.
create table public.push_receipts (
  id bigint generated always as identity primary key,
  tag text not null,
  stage text not null,
  ua text,
  at timestamptz not null default now()
);
alter table public.push_receipts enable row level security;
revoke all on table public.push_receipts from anon, authenticated;

create function public.push_received(p_tag text, p_stage text, p_ua text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.push_receipts where at < now() - interval '14 days';
  if (select count(*) from public.push_receipts where at > now() - interval '1 hour') >= 300 then return; end if;
  insert into public.push_receipts (tag, stage, ua) values (left(coalesce(p_tag, ''), 60), left(coalesce(p_stage, ''), 200), left(p_ua, 200));
end $$;
revoke all on function public.push_received(text, text, text) from public, anon, authenticated;
grant execute on function public.push_received(text, text, text) to anon, authenticated;
notify pgrst, 'reload schema';
