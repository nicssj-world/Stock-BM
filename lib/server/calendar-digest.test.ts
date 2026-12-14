import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { from, rpc, audit } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), audit: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => ({ from, rpc }) }))
vi.mock('@/lib/server/audit', () => ({ writeAudit: audit, writeSystemAudit: audit }))
import { runDigest } from './calendar'

type Row = Record<string, unknown>
let tables: Record<string, Row[]>
let requests: { destination: string; payload: Row }[]
const book = (id: string, name: string, destination: string | null = null): Row => ({ id, name, line_group_id: destination, is_active: true, is_default: id === 'team', sort_order: 1 })
const type = (calendar: string, name: string, enabled = true): Row => ({ id: name, calendar_id: calendar, name, in_line_digest: enabled, kind: 'duty', color_key: 'green', icon_key: 'clipboard', is_active: true })
const event = (calendar: string, typeId: string): Row => ({ id: typeId, calendar_id: calendar, type_id: typeId, start_date: '2026-12-15', end_date: '2026-12-15', day_part: 'full', user_id: 'person', title: null, note: 'PRIVATE NOTE', deleted_at: null })

beforeEach(() => {
  vi.stubEnv('CALENDAR_LINE_GROUP_ID', 'shared-group')
  vi.stubEnv('LINE_CHANNEL_ACCESS_TOKEN', 'test-token')
  vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'example.test')
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
  audit.mockResolvedValue(undefined)
  tables = {
    nipt_users: [{ id: 'person', display_name: 'Somrat M.', is_active: true }], bm_user_access: [], bm_calendar_holidays: [],
    bm_calendars: [book('team', 'ปฏิทินทีม'), book('ot', 'NIPT OT'), book('run', 'NIPT RUN')],
    bm_calendar_types: [type('team', 'OT CD4'), type('ot', 'OT NIPT', false), type('run', 'EXT 1'), type('run', 'LIB 1')],
    bm_calendar_events: [event('team', 'OT CD4'), event('ot', 'OT NIPT'), event('run', 'EXT 1'), event('run', 'LIB 1')],
    bm_calendar_digest_runs: [], bm_calendar_digest_batches: [],
  }
  requests = []
  from.mockImplementation((name: string) => {
    let rows = tables[name] ?? []
    const q = {
      select: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
      eq: vi.fn((key: string, value: unknown) => { rows = rows.filter((r) => r[key] === value); return q }),
      is: vi.fn((key: string, value: unknown) => { rows = rows.filter((r) => r[key] === value); return q }),
      gte: vi.fn().mockReturnThis(), lte: vi.fn().mockReturnThis(),
      upsert: vi.fn((row: Row) => { tables[name].push(row); return q }),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(resolve),
    }
    return q
  })
  rpc.mockImplementation(async (name: string, args: Row) => {
    if (name === 'bm_claim_calendar_digest') {
      requests.push({ destination: args.p_destination as string, payload: args.p_payload as Row })
      return { data: { id: 'batch', claim_id: 'lease', claimed: true, status: 'sending', retry_key: 'stable-key', fallback_retry_key: 'fallback-key', use_fallback: false, payload: args.p_payload }, error: null }
    }
    return { data: null, error: null }
  })
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks() })

describe('calendar digest cron integration', () => {
  it('sends one merged request, excludes disabled OT and never includes private notes', async () => {
    const result = await runDigest('2026-12-14')
    expect(fetch).toHaveBeenCalledOnce()
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string)
    expect(body.to).toBe('shared-group')
    expect(body.messages).toHaveLength(1)
    expect(body.messages[0].type).toBe('flex')
    const json = JSON.stringify(body)
    expect(json).toContain('OT CD4')
    expect(json).toContain('EXT 1')
    expect(json).toContain('LIB 1')
    expect(json).not.toContain('OT NIPT')
    expect(json).not.toContain('PRIVATE NOTE')
    expect(result.results.find((r) => r.calendarId === 'ot')?.status).toBe('skipped')
    expect(requests[0].payload.calendars).toHaveLength(2)
    expect(body.messages[0].sender.name).toBe('น้องเบคล่อน')
  })

  it('does not merge different destinations', async () => {
    tables.bm_calendars[2].line_group_id = 'another-group'
    await runDigest('2026-12-14')
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(requests.map((r) => r.destination)).toEqual(['shared-group', 'another-group'])
  })

  it('continues delivering other groups when one group fails', async () => {
    tables.bm_calendars[2].line_group_id = 'another-group'
    vi.mocked(fetch).mockRejectedValueOnce(new Error('timeout'))
    await expect(runDigest('2026-12-14')).rejects.toMatchObject({ status: 502 })
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(rpc).toHaveBeenCalledWith('bm_finish_calendar_digest', expect.objectContaining({ p_status: 'sent' }))
  })

  it('still sends an explicitly configured group if another calendar has no destination', async () => {
    vi.stubEnv('CALENDAR_LINE_GROUP_ID', '')
    vi.stubEnv('LINE_GROUP_ID', '')
    tables.bm_calendars[2].line_group_id = 'another-group'
    await expect(runDigest('2026-12-14')).rejects.toMatchObject({ status: 502 })
    expect(fetch).toHaveBeenCalledOnce()
    expect(requests[0].destination).toBe('another-group')
  })

  it('preserves old sent records during rollout and sends only the remaining calendar', async () => {
    tables.bm_calendar_digest_runs.push({ calendar_id: 'team', digest_date: '2026-12-14', status: 'sent' })
    const result = await runDigest('2026-12-14')
    expect(result.results.find((r) => r.calendarId === 'team')).toMatchObject({ status: 'sent', duplicate: true })
    expect(JSON.stringify(requests[0].payload.messages)).not.toContain('OT CD4')
  })

  it('replays a frozen snapshot without rebuilding from edited live events', async () => {
    const payload = { calendars: [{ id: 'team', name: 'ปฏิทินทีม', message: 'stored' }], messages: [{ type: 'flex', altText: 'stored snapshot' }], fallbackMessages: [{ type: 'text', text: 'stored snapshot' }] }
    tables.bm_calendar_digest_batches.push({ digest_date: '2026-12-14', destination: 'shared-group', payload })
    tables.bm_calendar_events = []
    await runDigest('2026-12-14')
    expect(requests[0].payload).toBe(payload)
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string)
    expect(body.messages).toEqual(payload.messages)
  })

  it('accepts only a LINE 409 that identifies the previously accepted request', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status: 409, headers: { 'x-line-accepted-request-id': 'previous' } }))
    await expect(runDigest('2026-12-14')).resolves.toBeDefined()
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status: 409 }))
    await expect(runDigest('2026-12-14')).rejects.toMatchObject({ status: 502 })
  })
})
