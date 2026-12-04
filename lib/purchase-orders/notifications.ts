import { deliveryReceiveHref, type DeliveryStatus } from '@/lib/purchase-orders/delivery'

export type NotificationItem = {
  id: string
  kind: 'po_delivery_uploaded'
  purchaseOrderId: string
  poNumber: string
  attachmentId: string
  fileName: string
  actorName: string | null
  createdAt: string
  readAt: string | null
  status: DeliveryStatus
  receiptId: string | null
}
export type NotificationInbox = { items: NotificationItem[]; total: number; unread: number }

export const NOTIFICATION_PAGE_SIZE = 30
export const EMPTY_INBOX: NotificationInbox = { items: [], total: 0, unread: 0 }
export const notificationStatusLabels: Record<DeliveryStatus, string> = { pending: 'รอรับเข้า', draft: 'กำลังรับเข้า', received: 'รับเข้าแล้ว', cancelled: 'ยกเลิก' }

/** Where a notification leads: receive a pending .xlsx, open its receipt, or the order. */
export function notificationHref(item: NotificationItem, receivingEnabled: boolean) {
  if (item.status === 'received' && item.receiptId) return `/receiving/receipts/${encodeURIComponent(item.receiptId)}/report`
  if (item.status === 'pending' && receivingEnabled && /\.xlsx$/i.test(item.fileName)) return deliveryReceiveHref(item.purchaseOrderId, item.attachmentId)
  return `/purchase-orders/${encodeURIComponent(item.purchaseOrderId)}`
}
