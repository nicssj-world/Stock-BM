import { describe, expect, it, vi } from 'vitest'
import { deliverDigest, LineDigestRejected, type DigestOutbox, type DigestPayload, type DigestClaim } from './digest-delivery'

const payload: DigestPayload = { calendars: [{ id: 'a', name: 'Team', message: 'original' }], messages: [{ type: 'flex', altText: 'original' }], fallbackMessages: [{ type: 'text', text: 'original' }] }
function fixture(overrides: Partial<DigestClaim> = {}) {
  const claim: DigestClaim = { claimed: true, id: 'batch', claimId: 'lease', status: 'sending', retryKey: 'flex-key', fallbackRetryKey: 'text-key', useFallback: false, payload: structuredClone(payload), ...overrides }
  const store: DigestOutbox = { claim: vi.fn(async () => claim), useFallback: vi.fn(async () => {}), finish: vi.fn(async () => {}) }
  return { store, claim }
}

describe('durable group digest delivery', () => {
  it('sends the stored snapshot and retry key even when live data changed', async () => {
    const { store } = fixture()
    const send = vi.fn(async () => {})
    const result = await deliverDigest(store, '2026-12-14', 'group', { ...payload, messages: [{ type: 'text', text: 'changed' }] }, send)
    expect(send).toHaveBeenCalledWith(payload.messages, 'flex-key')
    expect(store.finish).toHaveBeenCalledWith('batch', 'lease', 'sent')
    expect(result).toMatchObject({ status: 'sent', duplicate: false, calendars: payload.calendars })
  })

  it.each(['sent', 'sending'] as const)('does not send when another worker owns or finished the batch (%s)', async (status) => {
    const { store } = fixture({ claimed: false, status })
    const send = vi.fn()
    await expect(deliverDigest(store, '2026-12-14', 'group', payload, send)).resolves.toMatchObject({ status, duplicate: true })
    expect(send).not.toHaveBeenCalled()
    expect(store.finish).not.toHaveBeenCalled()
  })

  it('persists fallback mode before using its distinct stable retry key', async () => {
    const { store } = fixture()
    const order: string[] = []
    vi.mocked(store.useFallback).mockImplementation(async () => { order.push('persist') })
    const send = vi.fn().mockRejectedValueOnce(new LineDigestRejected('400')).mockImplementationOnce(async () => { order.push('send') })
    await deliverDigest(store, '2026-12-14', 'group', payload, send)
    expect(order).toEqual(['persist', 'send'])
    expect(send).toHaveBeenNthCalledWith(2, payload.fallbackMessages, 'text-key')
    expect(store.finish).toHaveBeenCalledWith('batch', 'lease', 'sent')
  })

  it('retries text directly after fallback has already been selected', async () => {
    const { store } = fixture({ useFallback: true })
    const send = vi.fn(async () => {})
    await deliverDigest(store, '2026-12-14', 'group', payload, send)
    expect(send).toHaveBeenCalledOnce()
    expect(send).toHaveBeenCalledWith(payload.fallbackMessages, 'text-key')
  })

  it('records a transient failure and never falls back for timeouts', async () => {
    const { store } = fixture()
    const send = vi.fn().mockRejectedValue(new Error('timeout'))
    await expect(deliverDigest(store, '2026-12-14', 'group', payload, send)).rejects.toThrow('timeout')
    expect(send).toHaveBeenCalledOnce()
    expect(store.useFallback).not.toHaveBeenCalled()
    expect(store.finish).toHaveBeenCalledWith('batch', 'lease', 'failed', 'timeout')
  })

  it('does not send a rejected primary text request again under the fallback key', async () => {
    const { store } = fixture({ payload: { ...payload, messages: payload.fallbackMessages } })
    const send = vi.fn().mockRejectedValue(new LineDigestRejected('invalid text'))
    await expect(deliverDigest(store, '2026-12-14', 'group', payload, send)).rejects.toThrow('invalid text')
    expect(send).toHaveBeenCalledOnce()
    expect(store.useFallback).not.toHaveBeenCalled()
  })

  it('propagates completion-write failures so the accepted request can be retried with the same key', async () => {
    const { store } = fixture()
    vi.mocked(store.finish).mockRejectedValueOnce(new Error('database unavailable'))
    await expect(deliverDigest(store, '2026-12-14', 'group', payload, vi.fn(async () => {}))).rejects.toThrow('database unavailable')
    expect(store.finish).toHaveBeenCalledWith('batch', 'lease', 'failed', 'database unavailable')
  })
})
