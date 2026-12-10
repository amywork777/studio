-- The numbers page's daily counts, kept per day so a long span reads a small table. Run after schema.sql, in the
-- Supabase SQL editor; running it again is harmless. `usage_daily` holds one row per UTC day, event, version and
-- install for every day before `usage_daily_state.through`; pg_cron refreshes it every 10 minutes, and the two
-- `_since` functions read it and count the days since `through` (today) live from usage_events.

create extension if not exists pg_cron;

create table if not exists public.usage_daily (
  day date not null,
  event text not null,
  version text not null,
  install uuid not null,
  times bigint not null,
  primary key (day, event, version, install)
);
create index if not exists usage_daily_install on public.usage_daily (install);

create table if not exists public.usage_daily_state (
  id boolean primary key default true check (id),
  through date not null,          -- every day before this one is in usage_daily
  received timestamptz not null   -- rows received before this are counted there
);

-- As with usage_events: row-level security on and no policy, so only the service role and the owner reach them.
alter table public.usage_daily enable row level security;
alter table public.usage_daily_state enable row level security;
revoke all on public.usage_daily, public.usage_daily_state from anon, authenticated;

-- A refresh finds the days late rows landed in (a Studio sends what it kept while offline) by when they came.
create index if not exists usage_events_received_at on public.usage_events (received_at);
-- The page counts and lists failed turns over its whole span.
create index if not exists usage_events_failed_turns on public.usage_events (at)
  where event = 'provider.turn.completed' and properties ->> 'terminalStatus' = 'failed';

-- Recounts the days before today that are missing or got rows since the last refresh. The lock keeps a refresh and
-- a forget (below) from interleaving, so a forgotten install's rows are never counted back in.
create or replace function public.usage_daily_refresh()
  returns void
  language plpgsql set search_path = '' as $$
declare
  started timestamptz := now();
  today date := (started at time zone 'UTC')::date;
  state public.usage_daily_state;
  first date;
  late date[];
  d date;
begin
  perform pg_advisory_xact_lock(hashtext('usage_daily'));
  select * into state from public.usage_daily_state where id;
  if not found then
    -- The first run counts every day since the first row, at most a year back (the page shows 90 days).
    select (min(at) at time zone 'UTC')::date into first from public.usage_events;
    state := row(true, greatest(coalesce(first, today), today - 366), started);
    late := '{}';
  else
    -- Five minutes of overlap catches inserts that committed after the last refresh began.
    late := array(
      select distinct (at at time zone 'UTC')::date from public.usage_events
      where received_at > state.received - interval '5 minutes'
        and at < today::timestamp at time zone 'UTC'
        and at >= (today - 366)::timestamp at time zone 'UTC'
    );
  end if;
  for d in
    select unnest(late)
    union
    select generate_series(state.through, today - 1, interval '1 day')::date
  loop
    delete from public.usage_daily where day = d;
    insert into public.usage_daily (day, event, version, install, times)
      select d, event, version, install, count(*)
      from public.usage_events
      where at >= d::timestamp at time zone 'UTC' and at < (d + 1)::timestamp at time zone 'UTC'
      group by event, version, install;
  end loop;
  insert into public.usage_daily_state (id, through, received) values (true, today, started)
    on conflict (id) do update set through = excluded.through, received = excluded.received;
end
$$;

-- Turning off Share usage data deletes an install's rows from usage_events (/v1/forget); this deletes its counts too.
create or replace function public.usage_daily_forget()
  returns trigger
  language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('usage_daily'));
  delete from public.usage_daily where install in (select distinct install from gone);
  return null;
end
$$;
drop trigger if exists usage_daily_forget on public.usage_events;
create trigger usage_daily_forget after delete on public.usage_events
  referencing old table as gone for each statement execute function public.usage_daily_forget();

-- What the numbers page and numbers.mjs read: the views' rows from `since`, from usage_daily before `through` and
-- live from usage_events after it. With no refresh yet, everything is live.
create or replace function public.usage_daily_installs_since(since date)
  returns table (day date, installs bigint)
  language sql stable security invoker set search_path = '' as $$
  with state as (select coalesce((select through from public.usage_daily_state where id), since) as through),
  seen as (
    select d.day, d.install from public.usage_daily d, state
    where d.day >= since and d.day < state.through
    union all
    select (e.at at time zone 'UTC')::date, e.install from public.usage_events e, state
    where e.at >= greatest(since, state.through)::timestamp at time zone 'UTC'
  )
  select day, count(distinct install) from seen group by 1
$$;

create or replace function public.usage_daily_events_since(since date)
  returns table (day date, event text, times bigint, installs bigint)
  language sql stable security invoker set search_path = '' as $$
  with state as (select coalesce((select through from public.usage_daily_state where id), since) as through),
  seen as (
    select d.day, d.event, d.install, d.times from public.usage_daily d, state
    where d.day >= since and d.day < state.through
    union all
    select (e.at at time zone 'UTC')::date, e.event, e.install, 1 from public.usage_events e, state
    where e.at >= greatest(since, state.through)::timestamp at time zone 'UTC'
  )
  select day, event, sum(times)::bigint, count(distinct install) from seen group by 1, 2
$$;

-- Only the service role reads the counts, and only the owner (pg_cron) refreshes them.
revoke execute on function public.usage_daily_installs_since(date), public.usage_daily_events_since(date)
  from public, anon, authenticated;
grant execute on function public.usage_daily_installs_since(date), public.usage_daily_events_since(date)
  to service_role;
revoke execute on function public.usage_daily_refresh(), public.usage_daily_forget()
  from public, anon, authenticated, service_role;

select cron.schedule('usage-daily-refresh', '*/10 * * * *', 'select public.usage_daily_refresh()');

-- The first fill, now rather than at the next 10 minutes.
select public.usage_daily_refresh();
