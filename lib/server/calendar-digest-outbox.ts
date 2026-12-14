import 'server-only'
import type { DigestClaim, DigestOutbox } from '@/lib/calendar/digest-delivery'
import { getAdminClient } from '@/lib/supabase/admin'

export function calendarDigestOutbox(): DigestOutbox {
  const admin = getAdminClient()
  return {
    async claim(date, destination, payload) {
      const { data, error } = await admin.rpc('bm_claim_calendar_digest', { p_date: date, p_destination: destination, p_payload: payload })
      if (error) throw new Error(error.message)
      if (!data) return null
      const row = data as Record<string, unknown>
      return {
        id: row.id, claimId: row.claim_id, claimed: row.claimed, status: row.status,
        retryKey: row.retry_key, fallbackRetryKey: row.fallback_retry_key,
        useFallback: row.use_fallback, payload: row.payload,
      } as DigestClaim
    },
    async useFallback(id, claimId) {
      const { data, error } = await admin.from('bm_calendar_digest_batches').update({ use_fallback: true })
        .eq('id', id).eq('claim_id', claimId).eq('status', 'sending').select('id').maybeSingle()
      if (error) throw new Error(error.message)
      if (!data) throw new Error('Digest lease lost')
    },
    async finish(id, claimId, status, error) {
      const result = await admin.rpc('bm_finish_calendar_digest', { p_id: id, p_claim_id: claimId, p_status: status, p_error: error ?? null })
      if (result.error) throw new Error(result.error.message)
    },
  }
}
