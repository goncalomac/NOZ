-- Reminders for events. Run once, after the function "avisos" exists.
-- The server sees when to ring and for whom. Titles and notes stay locked inside items.blob.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- phones that asked for notifications
create table public.push_subs (
  endpoint text primary key check (endpoint like 'https://%' and length(endpoint) < 1500),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  p256dh text not null check (length(p256dh) < 200),
  auth text not null check (length(auth) < 100),
  created_at timestamptz not null default now()
);
create index push_subs_user on public.push_subs (user_id);
alter table public.push_subs enable row level security;
create policy own on public.push_subs for all to authenticated
  using ((select public.is_member()) and user_id = (select auth.uid()))
  with check ((select public.is_member()) and user_id = (select auth.uid()));

-- when to ring. ev is the event's row, so a deleted event takes its reminders with it. No ev: a test.
create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  ev uuid references public.items on delete cascade,
  at timestamptz not null default now(),
  sent timestamptz,
  tries smallint not null default 0
);
create index reminders_due on public.reminders (at) where sent is null;
create index reminders_ev on public.reminders (ev);
create index reminders_user on public.reminders (user_id);
alter table public.reminders enable row level security;
create policy couple_read on public.reminders for select to authenticated using ((select public.is_member()));
create policy couple_add on public.reminders for insert to authenticated with check ((select public.is_member()));
create policy couple_del on public.reminders for delete to authenticated using ((select public.is_member()));

revoke all on public.push_subs, public.reminders from anon, authenticated;
grant select, insert, update, delete on public.push_subs to authenticated;
grant select, delete on public.reminders to authenticated;
grant insert (id, user_id, ev, at) on public.reminders to authenticated;

-- who the other one is, so either phone can add the reminders of both. Only an id, only for the couple.
create function public.partner_id() returns uuid language sql stable security definer set search_path to '' as $$
  select u.id from auth.users u join public.members m on lower(m.email) = lower(u.email)
  where u.id <> (select auth.uid()) and (select public.is_member()) limit 1
$$;
revoke execute on function public.partner_id() from public, anon;
grant execute on function public.partner_id() to authenticated;

-- the password between the clock and the function: random, made here, never shown
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'noz_avisos');

-- every minute, but the function is only called when something is due
select cron.schedule('noz-avisos', '* * * * *', $$
  select net.http_post(
    url := 'https://cwfqmdopuaefshunxupr.supabase.co/functions/v1/avisos',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-noz-key', (select decrypted_secret from vault.decrypted_secrets where name = 'noz_avisos')),
    body := '{}'::jsonb, timeout_milliseconds := 25000)
  where exists (select 1 from public.reminders where sent is null and at <= now() and at > now() - interval '6 hours')
$$);
select cron.schedule('noz-avisos-limpar', '17 4 * * *', $$
  delete from public.reminders where at < now() - interval '2 days';
  delete from cron.job_run_details where end_time < now() - interval '2 days'
$$);
