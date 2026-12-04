import 'server-only'

import type { BmActor } from '@/lib/bm/types'
import { EMPTY_INBOX, type NotificationInbox, type NotificationItem } from '@/lib/purchase-orders/notifications'
import { HttpError } from '@/lib/server/errors'
import { getAdminClient } from '@/lib/supabase/admin'

type RecordRow = Record<string, unknown>
const str = (value: unknown) => (typeof value === 'string' ? value : '')
const nullableStr = (value: unknown) => (typeof value === 'string' && value ? value : null)

/** The caller's own inbox; the database checks the role again on every read. */
export async function getNotificationInbox(actor: BmActor, offset: number): Promise<NotificationInbox> {
  if (actor.role !== 'Admin' && actor.role !== 'Staff') return EMPTY_INBOX
  const { data, error } = await getAdminClient().rpc('bm_notification_inbox', { p_actor: actor.id, p_offset: Math.max(0, Math.trunc(offset)) })
  if (error) throw new HttpError(500, 'โหลดการแจ้งเตือนไม่สำเร็จ')
  const row = (data ?? {}) as RecordRow
  const items = (Array.isArray(row.items) ? row.items : []) as RecordRow[]
  return {
    total: Number(row.total ?? 0),
    unread: Number(row.unread ?? 0),
    items: items.map((item): NotificationItem => ({
      id: str(item.id), kind: 'po_delivery_uploaded', purchaseOrderId: str(item.purchaseOrderId), poNumber: str(item.poNumber),
      attachmentId: str(item.attachmentId), fileName: str(item.fileName), actorName: nullableStr(item.actorName), createdAt: str(item.createdAt),
      readAt: nullableStr(item.readAt), status: (['pending', 'draft', 'received', 'cancelled'].includes(str(item.status)) ? str(item.status) : 'pending') as NotificationItem['status'],
      receiptId: nullableStr(item.receiptId),
    })),
  }
}

export async function markNotificationsRead(actor: BmActor, id: string | null) {
  const { data, error } = await getAdminClient().rpc('bm_notification_mark_read', { p_actor: actor.id, p_id: id })
  if (error) throw new HttpError(error.message.includes('BM_ACCESS_DENIED') ? 403 : 500, 'บันทึกสถานะอ่านไม่สำเร็จ')
  return Number(data ?? 0)
}
