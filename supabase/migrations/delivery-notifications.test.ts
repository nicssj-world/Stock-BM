import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { notificationHref, type NotificationItem } from '@/lib/purchase-orders/notifications'

const sql = readFileSync(join(process.cwd(), 'supabase/migrations/202612040003_bm_delivery_notifications.sql'), 'utf8')

describe('delivery-note notifications (CHEM-IMMUNO port, no Realtime)', () => {
  it('creates one entry per file and Admin/Staff receiver, never for the uploader', () => {
    expect(sql).toContain('unique (recipient_id, kind, attachment_id)')
    expect(sql).toContain("a.role in ('Admin', 'Staff') and a.user_id is distinct from new.uploaded_by")
    expect(sql).toContain('create trigger bm_notify_po_delivery_upload after insert on public.bm_attachments')
    expect(sql).not.toMatch(/realtime\./i)
  })

  it('checks the role again on every read and only marks the caller\'s own entries', () => {
    expect(sql).toContain("if v_role not in ('Admin', 'Staff') then")
    expect(sql).toContain('where recipient_id = p_actor and read_at is null')
  })

  it('leads pending .xlsx files to receiving only when receiving is enabled', () => {
    const item: NotificationItem = { id: 'n', kind: 'po_delivery_uploaded', purchaseOrderId: 'po', poNumber: 'PO-2569-0001', attachmentId: 'f', fileName: 'bill.xlsx', actorName: null, createdAt: '', readAt: null, status: 'pending', receiptId: null }
    expect(notificationHref(item, true)).toBe('/receiving?po=po&delivery=f')
    expect(notificationHref(item, false)).toBe('/purchase-orders/po')
    expect(notificationHref({ ...item, fileName: 'bill.xls' }, true)).toBe('/purchase-orders/po')
    expect(notificationHref({ ...item, status: 'received', receiptId: 'r' }, true)).toBe('/receiving/receipts/r/report')
  })
})
