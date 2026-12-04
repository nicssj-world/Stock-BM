// Shared metadata for purchase-order delivery notes (CHEM-IMMUNO src/lib/po-delivery.ts).

export const DELIVERY_ENTITY_TYPE = 'purchase-order-delivery'
export const DELIVERY_KIND = 'delivery-note'
export const DELIVERY_LIMIT = 4 * 1024 * 1024

export type DeliveryStatus = 'pending' | 'draft' | 'received' | 'cancelled'

export type DeliveryFile = {
  purchaseOrderId: string
  poNumber: string
  attachmentId: string
  fileName: string
  sizeBytes: number | null
  uploadedAt: string
  uploaderName: string | null
  status: DeliveryStatus
  receiptId: string | null
  receiptNo: string | null
  receiptOwnerName: string | null
  /** True when the current user owns the open draft receipt for this file. */
  ownDraft: boolean
  billNumber: string | null
}

export type DeliverySource = { purchaseOrderId: string; attachmentId: string; poNumber: string; fileName: string }

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export const XLS_MIME = 'application/vnd.ms-excel'

const UNSAFE_NAME = /[\\/\u0000-\u001f\u007f]/

export function validDeliveryName(name: string) {
  return Boolean(name) && /\.(xlsx|xls)$/i.test(name) && !UNSAFE_NAME.test(name) && new TextEncoder().encode(name).length <= 150
}

/** Excel by name and by magic bytes (xlsx = zip, xls = OLE2). Returns the MIME type or null. */
export function deliveryMime(name: string, bytes: Uint8Array): string | null {
  if (!validDeliveryName(name) || bytes.length === 0 || bytes.length > DELIVERY_LIMIT) return null
  const xlsx = /\.xlsx$/i.test(name)
  const signature = xlsx ? [0x50, 0x4b, 0x03, 0x04] : [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
  if (!signature.every((value, index) => bytes[index] === value)) return null
  return xlsx ? XLSX_MIME : XLS_MIME
}

export function deliveryStatusLabel(file: Pick<DeliveryFile, 'status'>) {
  if (file.status === 'draft') return 'กำลังรับเข้า'
  if (file.status === 'received') return 'รับเข้าแล้ว'
  if (file.status === 'cancelled') return 'ใบสั่งซื้อยกเลิก'
  return 'รอรับเข้า'
}

export function deliveryReceiveHref(purchaseOrderId: string, attachmentId: string) {
  return `/receiving?po=${encodeURIComponent(purchaseOrderId)}&delivery=${encodeURIComponent(attachmentId)}`
}

/** A Bill whose Customer PO names another order, or a consignment Bill, must not be received against this order. */
export function deliveryPoMismatch(bill: { poNumber: string; rows: readonly { customerPo: string }[] }, poNumber: string) {
  const own = poNumber.trim().toLowerCase()
  if (bill.rows.some((row) => row.customerPo.trim().toLowerCase() === 'consignment')) return true
  return Boolean(bill.poNumber.trim()) && bill.poNumber.trim().toLowerCase() !== own
}
