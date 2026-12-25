-- Stage 15 · Business outreach list in the staff app.
-- The companies to contact (built outside the app from public lists) and the work done on each one:
-- status, person, email, phone, notes. Staff read and edit with the shift token. Nothing is sent from here.

create table public.outreach_leads (
  id text primary key,
  rank int not null,
  data jsonb not null
);
create index outreach_leads_rank_idx on public.outreach_leads (rank);

create table public.outreach_state (
  lead_id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text
);

alter table public.outreach_leads enable row level security;
alter table public.outreach_state enable row level security;
revoke all on table public.outreach_leads from anon, authenticated;
revoke all on table public.outreach_state from anon, authenticated;

create function public.staff_outreach(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  return jsonb_build_object('staff', s.name,
    'leads', (select coalesce(jsonb_agg(l.data order by l.rank), '[]'::jsonb) from public.outreach_leads l),
    'state', (select coalesce(jsonb_object_agg(o.lead_id, o.data), '{}'::jsonb) from public.outreach_state o));
end $$;

-- Saves the work done on one company: the whole note of that company, as the page holds it.
create function public.staff_outreach_save(p_token text, p_id text, p_state jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.staff := app.staff_auth(p_token);
begin
  if p_id is null or length(p_id) > 200 or jsonb_typeof(p_state) is distinct from 'object' or length(p_state::text) > 6000 then
    raise exception 'BAD_OUTREACH';
  end if;
  insert into public.outreach_state (lead_id, data, updated_by) values (p_id, p_state, s.name)
  on conflict (lead_id) do update set data = excluded.data, updated_at = now(), updated_by = excluded.updated_by;
end $$;

revoke all on function public.staff_outreach(text), public.staff_outreach_save(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.staff_outreach(text), public.staff_outreach_save(text, text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
