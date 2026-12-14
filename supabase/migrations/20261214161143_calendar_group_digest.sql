-- Immutable outbox: one LINE request per resolved destination and send day.
-- Service-only because destination and payload contain private calendar information.
create table public.bm_calendar_digest_batches (
  id uuid primary key default gen_random_uuid(),
  digest_date date not null,
  destination text not null check (length(destination) between 1 and 64),
  payload jsonb not null check (jsonb_typeof(payload->'calendars') = 'array'),
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  retry_key uuid not null default gen_random_uuid(),
  fallback_retry_key uuid not null default gen_random_uuid(),
  use_fallback boolean not null default false,
  claim_id uuid,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  error text,
  unique (digest_date, destination)
);
alter table public.bm_calendar_digest_batches enable row level security;
revoke all on public.bm_calendar_digest_batches from public, anon, authenticated;
grant select, insert, update on public.bm_calendar_digest_batches to service_role;

create function public.bm_claim_calendar_digest(p_date date, p_destination text, p_payload jsonb)
returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  batch public.bm_calendar_digest_batches;
  member jsonb;
  claimed boolean := false;
begin
  -- Serialize preparation as well as claiming, including the first insert.
  perform pg_advisory_xact_lock(hashtextextended('calendar-digest:' || p_date::text, 0));
  select * into batch from public.bm_calendar_digest_batches
    where digest_date = p_date and destination = p_destination for update;
  if not found then
    if jsonb_array_length(p_payload->'calendars') = 0 then return null; end if;
    for member in select value from jsonb_array_elements(p_payload->'calendars') loop
      -- Rollout: never resend a calendar already handled by the old cron.
      if exists (select 1 from public.bm_calendar_digest_runs where calendar_id = (member->>'id')::uuid
        and digest_date = p_date and (status in ('sent','skipped')
          or (status = 'sending' and started_at > now() - interval '10 minutes'))) then
        raise exception 'Calendar digest already handled or in progress; refresh before retry';
      end if;
      -- A destination edited after an uncertain send must not create a second request.
      if exists (select 1 from public.bm_calendar_digest_batches b where b.digest_date = p_date
        and exists (select 1 from jsonb_array_elements(b.payload->'calendars') c where c->>'id' = member->>'id')) then
        raise exception 'Calendar already belongs to another digest batch; reconcile before retry';
      end if;
    end loop;
    insert into public.bm_calendar_digest_batches(digest_date,destination,payload)
      values(p_date,p_destination,p_payload) returning * into batch;
  end if;
  if batch.status <> 'sent' and (batch.status <> 'sending' or batch.started_at <= now() - interval '10 minutes') then
    -- LINE retry-key retention is 24 hours. Stop before expiry instead of risking a second delivery.
    if batch.created_at <= now() - interval '23 hours' then
      raise exception 'Digest retry window expired; reconcile LINE delivery before retry';
    end if;
    update public.bm_calendar_digest_batches set status='sending', claim_id=gen_random_uuid(),
      attempts=attempts+1, started_at=now(), finished_at=null, error=null where id=batch.id returning * into batch;
    claimed := true;
    for member in select value from jsonb_array_elements(batch.payload->'calendars') loop
      insert into public.bm_calendar_digest_runs(calendar_id,digest_date,status,message,attempts,started_at)
        values((member->>'id')::uuid,p_date,'sending',member->>'message',batch.attempts,now())
      on conflict(calendar_id,digest_date) do update set status='sending',message=excluded.message,
        attempts=excluded.attempts,started_at=excluded.started_at,finished_at=null,error=null;
    end loop;
  end if;
  return to_jsonb(batch) || jsonb_build_object('claimed',claimed);
end;
$$;

create function public.bm_finish_calendar_digest(p_id uuid, p_claim_id uuid, p_status text, p_error text default null)
returns void language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  batch public.bm_calendar_digest_batches;
  member jsonb;
begin
  if p_status not in ('sent','failed') then raise exception 'Invalid digest completion status'; end if;
  update public.bm_calendar_digest_batches set status=p_status,finished_at=now(),error=p_error
    where id=p_id and claim_id=p_claim_id and status='sending' returning * into batch;
  if not found then raise exception 'Digest lease lost'; end if;
  for member in select value from jsonb_array_elements(batch.payload->'calendars') loop
    update public.bm_calendar_digest_runs set status=p_status,finished_at=now(),error=p_error
      where calendar_id=(member->>'id')::uuid and digest_date=batch.digest_date;
  end loop;
end;
$$;

revoke all on function public.bm_claim_calendar_digest(date,text,jsonb) from public, anon, authenticated;
revoke all on function public.bm_finish_calendar_digest(uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.bm_claim_calendar_digest(date,text,jsonb) to service_role;
grant execute on function public.bm_finish_calendar_digest(uuid,uuid,text,text) to service_role;
