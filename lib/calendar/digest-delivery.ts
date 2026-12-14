export interface DigestPayload {
  calendars: { id: string; name: string; message: string }[]
  messages: Record<string, unknown>[]
  fallbackMessages: Record<string, unknown>[]
}

export interface DigestClaim {
  id: string
  claimId: string
  claimed: boolean
  status: 'sending' | 'sent'
  retryKey: string
  fallbackRetryKey: string
  useFallback: boolean
  payload: DigestPayload
}

export interface DigestOutbox {
  claim(date: string, destination: string, payload: DigestPayload): Promise<DigestClaim | null>
  useFallback(id: string, claimId: string): Promise<void>
  finish(id: string, claimId: string, status: 'sent' | 'failed', error?: string): Promise<void>
}

export class LineDigestRejected extends Error {}

/** Only the persisted snapshot is sent. An uncertain acceptance keeps the same LINE retry key. */
export async function deliverDigest(
  store: DigestOutbox, date: string, destination: string, payload: DigestPayload,
  send: (messages: Record<string, unknown>[], retryKey: string) => Promise<void>,
) {
  const run = await store.claim(date, destination, payload)
  if (!run) return { status: 'skipped', duplicate: false, calendars: [] }
  if (!run.claimed) return { status: run.status, duplicate: true, calendars: run.payload.calendars }
  try {
    if (run.useFallback) {
      await send(run.payload.fallbackMessages, run.fallbackRetryKey)
    } else {
      try {
        await send(run.payload.messages, run.retryKey)
      } catch (error) {
        if (!(error instanceof LineDigestRejected) || !run.payload.messages.some((m) => m.type === 'flex')) throw error
        await store.useFallback(run.id, run.claimId)
        await send(run.payload.fallbackMessages, run.fallbackRetryKey)
      }
    }
    await store.finish(run.id, run.claimId, 'sent')
    return { status: 'sent', duplicate: false, calendars: run.payload.calendars }
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'send failed'
    // If recording the failure also fails, leave the lease to expire. Never invent a new batch.
    await store.finish(run.id, run.claimId, 'failed', reason)
    throw error
  }
}
