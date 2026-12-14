// Disposable in-memory PostgreSQL tests. Optional argv[2]: installed PGlite module URL.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const { PGlite } = await import(process.argv[2] || '@electric-sql/pglite')
const db = new PGlite()
const migration = await readFile(new URL('../supabase/migrations/20261214161143_calendar_group_digest.sql', import.meta.url), 'utf8')
const ids = Array.from({ length: 5 }, (_, n) => `00000000-0000-4000-8000-00000000000${n + 1}`)
const payload = (id, text = 'original') => ({ calendars: [{ id, name: 'Team', message: text }], messages: [{ type: 'text', text }], fallbackMessages: [{ type: 'text', text }] })
const query = async (sql, args = []) => (await db.query(sql, args)).rows
const claim = async (group, p, date = '2026-12-14') => (await query('select public.bm_claim_calendar_digest($1,$2,$3::jsonb) as result', [date, group, JSON.stringify(p)]))[0].result
const finish = (run, status) => query('select public.bm_finish_calendar_digest($1,$2,$3,null)', [run.id, run.claim_id, status])
let checks = 0
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create table public.bm_calendars(id uuid primary key);
    create table public.bm_calendar_digest_runs(
      calendar_id uuid references public.bm_calendars(id),digest_date date,status text,message text,
      attempts integer default 1,started_at timestamptz default now(),finished_at timestamptz,error text,
      primary key(calendar_id,digest_date)
    );
    grant select,insert,update on public.bm_calendar_digest_runs to service_role;
  `)
  for (const id of ids) await query('insert into public.bm_calendars values ($1)', [id])
  await db.exec(migration)
  await db.exec('set role service_role')
  const first = await claim('group-a', payload(ids[0]))
  assert.equal(first.claimed, true)
  const competing = await claim('group-a', payload(ids[0], 'edited'))
  assert.equal(competing.claimed, false)
  assert.equal(competing.retry_key, first.retry_key)
  checks++

  await finish(first, 'failed')
  const retry = await claim('group-a', payload(ids[0], 'edited'))
  assert.equal(retry.claimed, true)
  assert.equal(retry.payload.messages[0].text, 'original')
  assert.equal(retry.finished_at, null)
  assert.equal(retry.retry_key, first.retry_key)
  assert.equal(retry.fallback_retry_key, first.fallback_retry_key)
  assert.notEqual(retry.retry_key, retry.fallback_retry_key)
  checks++

  await assert.rejects(() => finish(first, 'sent'), /lease lost/)
  await finish(retry, 'sent')
  const done = await claim('group-a', payload(ids[0], 'later edit'))
  assert.equal(done.status, 'sent')
  assert.equal(done.claimed, false)
  const ledger = await query('select status,message from public.bm_calendar_digest_runs where calendar_id=$1', [ids[0]])
  assert.deepEqual(ledger, [{ status: 'sent', message: 'original' }])
  checks++

  await assert.rejects(() => claim('new-destination', payload(ids[0])), /already handled/)
  checks++
  await query("insert into public.bm_calendar_digest_runs(calendar_id,digest_date,status) values($1,'2026-12-14','skipped')", [ids[1]])
  await assert.rejects(() => claim('skipped-group', payload(ids[1])), /already handled/)
  checks++

  const stale = await claim('group-b', payload(ids[2]))
  await query("update public.bm_calendar_digest_batches set started_at=now()-interval '11 minutes',use_fallback=true where id=$1", [stale.id])
  const reclaimed = await claim('group-b', payload(ids[2], 'changed'))
  assert.equal(reclaimed.claimed, true)
  assert.equal(reclaimed.use_fallback, true)
  assert.notEqual(reclaimed.claim_id, stale.claim_id)
  assert.equal(reclaimed.retry_key, stale.retry_key)
  await assert.rejects(() => finish(stale, 'failed'), /lease lost/)
  await finish(reclaimed, 'sent')
  checks++

  const expired = await claim('group-c', payload(ids[3]))
  await finish(expired, 'failed')
  await query("update public.bm_calendar_digest_batches set created_at=now()-interval '24 hours' where id=$1", [expired.id])
  await assert.rejects(() => claim('group-c', payload(ids[3])), /retry window expired/)
  checks++

  const uncertain = await claim('old-destination', payload(ids[4]))
  await finish(uncertain, 'failed')
  await assert.rejects(() => claim('changed-destination', payload(ids[4])), /another digest batch/)
  checks++

  assert.equal(await claim('empty-group', { calendars: [] }), null)
  checks++
  await db.exec('reset role; set role authenticated')
  await assert.rejects(() => claim('unauthorized', payload(ids[0])), /permission denied/)
  await assert.rejects(() => query('select * from public.bm_calendar_digest_batches'), /permission denied/)
  checks++
  console.log(`PASS: ${checks} disposable PostgreSQL/PGlite outbox scenarios (no network or LINE sends)`)
} finally {
  await db.close()
}
