import 'server-only'

import type { BmActor } from '@/lib/bm/types'
import { DELIVERY_ENTITY_TYPE, DELIVERY_KIND, DELIVERY_LIMIT, deliveryMime, isConsignmentDeliveryBill, type DeliveryFile, type DeliveryStatus } from '@/lib/purchase-orders/delivery'
import type { ReceivedQuantity } from '@/lib/purchase-orders/rules'
import { groupSupplierBillLots, parseSupplierBillTable, type SupplierBillImport } from '@/lib/receiving/supplier-bill'
import { uploadAttachment } from '@/lib/server/attachments'
import { HttpError } from '@/lib/server/errors'
import { canViewOrder, getPurchaseOrder, isPoStaff } from '@/lib/server/purchase-orders'
import { readSupplierBillTable } from '@/lib/server/supplier-bill-xlsx'
import { approvedSupplierCodeAliases } from '@/lib/server/supplier-codes'
import { getAdminClient } from '@/lib/supabase/admin'

type RecordRow = Record<string, unknown>
const BUCKET = 'bm-quality'
const str = (value: unknown) => (typeof value === 'string' ? value : '')
const nullableStr = (value: unknown) => (typeof value === 'string' && value ? value : null)

const MESSAGES: Record<string, [number, string]> = {
  BM_ACCESS_DENIED: [403, 'เฉพาะผู้แทนที่ยืนยันใบสั่งซื้อหรือ Admin เท่านั้นที่แนบใบส่งของได้'],
  BM_PO_DELIVERY_NOT_ALLOWED: [409, 'แนบใบส่งของได้หลังผู้แทนขายยืนยันใบสั่งซื้อ และก่อนยกเลิกเท่านั้น'],
  BM_PO_DELIVERY_INVALID: [400, 'ข้อมูลใบส่งของไม่ถูกต้อง · โหลดหน้าใหม่'],
  BM_PO_DELIVERY_IMMUTABLE: [409, 'ใบส่งของเป็นหลักฐาน แก้ไขหรือลบไม่ได้'],
  BM_PO_DELIVERY_NOT_RECEIVABLE: [409, 'ใบสั่งซื้อนี้ถูกยกเลิกแล้ว จึงรับเข้าจากใบส่งของไม่ได้'],
  BM_PO_DELIVERY_FILE_NOT_FOUND: [404, 'ไม่พบไฟล์ใบส่งของ'],
  BM_PO_DELIVERY_BUSY: [409, 'ใบส่งของนี้มีใบรับเข้าอยู่แล้ว (ร่างหรือยืนยันแล้ว) · ห้ามรับซ้ำ'],
  BM_PO_DELIVERY_BILL_CONFLICT: [409, 'Bill นี้เชื่อมกับใบสั่งซื้อ ไฟล์ ผู้ขาย หรือวันที่อื่นอยู่แล้ว กรุณาตรวจสอบกับผู้แทนขาย'],
  BM_PO_DELIVERY_HEADER_LOCKED: [409, 'ใบรับเข้าที่มาจากใบส่งของเปลี่ยนผู้ขายไม่ได้'],
}

function throwDeliveryError(error: { message: string } | null) {
  if (!error) return
  const code = Object.keys(MESSAGES).find((key) => error.message.includes(key))
  if (code) {
    const [status, message] = MESSAGES[code]
    throw new HttpError(status, message)
  }
  throw new HttpError(500, 'ดำเนินการกับใบส่งของไม่สำเร็จ กรุณาลองใหม่')
}

/** Read access follows the order (staff and sales representatives), and only after the seller acknowledged. */
async function readableOrder(actor: BmActor, purchaseOrderId: string) {
  const order = await getPurchaseOrder(actor, purchaseOrderId)
  if (!order || order.header.status === 'draft' || !order.header.acknowledgedAt) throw new HttpError(404, 'ไม่พบใบสั่งซื้อ')
  return order
}

export function canUploadDelivery(actor: BmActor, header: { status: string; acknowledgedAt: string | null; acknowledgedBy: string | null }) {
  if (header.status !== 'ordered' || !header.acknowledgedAt) return false
  return actor.role === 'Admin' || (actor.role === 'SalesRep' && header.acknowledgedBy === actor.id)
}

function mapQueueRow(row: RecordRow, actor: BmActor): DeliveryFile {
  return {
    purchaseOrderId: str(row.purchase_order_id), poNumber: str(row.po_number), attachmentId: str(row.attachment_id),
    fileName: str(row.file_name), sizeBytes: row.size_bytes == null ? null : Number(row.size_bytes), uploadedAt: str(row.uploaded_at),
    uploaderName: nullableStr(row.uploader_name), status: str(row.status) as DeliveryStatus, receiptId: nullableStr(row.receipt_id),
    receiptNo: nullableStr(row.receipt_no), receiptOwnerName: nullableStr(row.receipt_owner_name),
    ownDraft: str(row.status) === 'draft' && str(row.receipt_created_by) === actor.id, billNumber: nullableStr(row.bill_number),
  }
}

export async function listDeliveryFiles(actor: BmActor, purchaseOrderId: string): Promise<DeliveryFile[]> {
  await readableOrder(actor, purchaseOrderId)
  const { data, error } = await getAdminClient().rpc('bm_po_delivery_queue', { p_order: purchaseOrderId })
  throwDeliveryError(error)
  return ((data ?? []) as RecordRow[]).map((row) => mapQueueRow(row, actor))
}

/** Receiving queue: delivery files of every order, for stock staff. */
export async function listDeliveryQueue(actor: BmActor): Promise<DeliveryFile[]> {
  if (!isPoStaff(actor)) return []
  const { data, error } = await getAdminClient().rpc('bm_po_delivery_queue', { p_order: null })
  throwDeliveryError(error)
  return ((data ?? []) as RecordRow[]).map((row) => mapQueueRow(row, actor)).filter((file) => file.status !== 'cancelled')
}

export async function uploadDeliveryFile(actor: BmActor, purchaseOrderId: string, file: File) {
  const order = await readableOrder(actor, purchaseOrderId)
  if (!canUploadDelivery(actor, order.header)) throw new HttpError(403, MESSAGES.BM_ACCESS_DENIED[1])
  if (file.size === 0 || file.size > DELIVERY_LIMIT) throw new HttpError(400, 'เลือกไฟล์ Excel (.xlsx หรือ .xls) ขนาดไม่เกิน 4 MB')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const mime = deliveryMime(file.name, bytes)
  if (!mime) throw new HttpError(400, 'ไฟล์ไม่ถูกต้อง กรุณาเลือก .xlsx หรือ .xls และใช้ชื่อไฟล์ไม่ยาวเกินไป')
  // The database re-checks the order state and the uploader when the metadata row is inserted.
  try {
    return await uploadAttachment({ module: 'stock', entityType: DELIVERY_ENTITY_TYPE, entityId: purchaseOrderId, kind: DELIVERY_KIND, file: new File([bytes], file.name, { type: mime }) }, actor)
  } catch (error) {
    if (error instanceof HttpError) throwDeliveryError({ message: error.message })
    throw error
  }
}

async function deliveryAttachment(purchaseOrderId: string, attachmentId: string) {
  const { data, error } = await getAdminClient().from('bm_attachments').select('id,storage_path,file_name,entity_id')
    .eq('id', attachmentId).eq('module', 'stock').eq('entity_type', DELIVERY_ENTITY_TYPE).eq('entity_id', purchaseOrderId).maybeSingle()
  if (error) throw new HttpError(500, 'อ่านใบส่งของไม่สำเร็จ')
  if (!data) throw new HttpError(404, 'ไม่พบไฟล์ใบส่งของ')
  return data as RecordRow
}

export async function deliveryDownloadUrl(actor: BmActor, purchaseOrderId: string, attachmentId: string) {
  await readableOrder(actor, purchaseOrderId)
  const row = await deliveryAttachment(purchaseOrderId, attachmentId)
  const { data, error } = await getAdminClient().storage.from(BUCKET).createSignedUrl(str(row.storage_path), 60, { download: str(row.file_name) })
  if (error || !data) throw new HttpError(404, 'ไม่พบเอกสารหรือไม่สามารถดาวน์โหลดได้')
  return data.signedUrl
}

/** Reads and parses the stored delivery file (never a browser copy) and checks it belongs to this order. */
async function parseStoredDelivery(purchaseOrderId: string, attachmentId: string) {
  const row = await deliveryAttachment(purchaseOrderId, attachmentId)
  const fileName = str(row.file_name)
  if (!/\.xlsx$/i.test(fileName)) throw new HttpError(400, 'ไฟล์ .xls ใช้ดาวน์โหลดได้เท่านั้น · ให้ผู้แทนแนบไฟล์ .xlsx รูปแบบ Bill เพื่อรับเข้า')
  const { data, error } = await getAdminClient().storage.from(BUCKET).download(str(row.storage_path))
  if (error || !data) throw new HttpError(404, 'อ่านไฟล์ใบส่งของไม่สำเร็จ')
  if (data.size > DELIVERY_LIMIT) throw new HttpError(400, 'ไฟล์มีขนาดเกิน 4 MB')
  const parsed = parseSupplierBillTable(await readSupplierBillTable(await data.arrayBuffer()))
  if (!parsed.ok) throw new HttpError(400, parsed.message)
  // The stored attachment and selected order ID identify the order, not the supplier's Customer PO.
  if (isConsignmentDeliveryBill(parsed.bill)) throw new HttpError(409, 'ใบส่งของ Consignment ไม่สามารถรับเข้าจากใบสั่งซื้อได้')
  return { bill: parsed.bill, fileName }
}

/** Same result as the supplier-Bill import, read from the delivery file on the order. Writes nothing. */
export async function importDeliveryForReceiving(actor: BmActor, purchaseOrderId: string, attachmentId: string, vendorId: string): Promise<SupplierBillImport> {
  if (!isPoStaff(actor)) throw new HttpError(403, 'Stock Staff or Admin permission required')
  const order = await readableOrder(actor, purchaseOrderId)
  if (order.header.status !== 'ordered' || !order.header.poNumber) throw new HttpError(409, MESSAGES.BM_PO_DELIVERY_NOT_RECEIVABLE[1])
  const queue = await listDeliveryFiles(actor, purchaseOrderId)
  const file = queue.find((entry) => entry.attachmentId === attachmentId)
  if (!file) throw new HttpError(404, 'ไม่พบไฟล์ใบส่งของ')
  if (file.status !== 'pending') throw new HttpError(409, file.status === 'draft' ? `ใบส่งของนี้กำลังรับเข้าโดย ${file.receiptOwnerName ?? 'เจ้าหน้าที่คนอื่น'}` : MESSAGES.BM_PO_DELIVERY_BUSY[1])
  const { bill, fileName } = await parseStoredDelivery(purchaseOrderId, attachmentId)

  const admin = getAdminClient()
  const [{ data: vendor, error: vendorError }, { data: items, error: itemError }, aliases] = await Promise.all([
    admin.from('bm_vendors').select('id,is_active').eq('id', vendorId).maybeSingle(),
    admin.from('bm_stock_items').select('id,item_code,catalog_no').eq('is_active', true),
    approvedSupplierCodeAliases(vendorId),
  ])
  if (vendorError || itemError) throw new HttpError(500, 'โหลดข้อมูลผู้ขายหรือสินค้าไม่สำเร็จ')
  if (!(vendor as RecordRow | null)?.is_active) throw new HttpError(404, 'ไม่พบ Vendor ที่ใช้งานอยู่')
  const grouped = groupSupplierBillLots(bill.rows, ((items ?? []) as RecordRow[]).map((row) => ({ id: str(row.id), itemCode: str(row.item_code), catalogNo: nullableStr(row.catalog_no) })), aliases)
  if (!grouped.ok) throw new HttpError(400, grouped.message)
  return { fileName: fileName.slice(0, 200), invoiceNumber: bill.invoiceNumber, invoiceDate: bill.invoiceDate, poNumber: order.header.poNumber, rowCount: bill.rows.length, lots: grouped.lots }
}

/**
 * Links a just-created draft receipt to its delivery file. The Bill identity comes from the stored file,
 * so a tampered browser request cannot claim another Bill. On failure the caller discards the new draft.
 */
export async function linkDeliveryReceipt(actor: BmActor, input: { purchaseOrderId: string; attachmentId: string; receiptId: string; vendorId: string }) {
  const order = await readableOrder(actor, input.purchaseOrderId)
  if (!order.header.poNumber) throw new HttpError(409, MESSAGES.BM_PO_DELIVERY_NOT_RECEIVABLE[1])
  const { bill } = await parseStoredDelivery(input.purchaseOrderId, input.attachmentId)
  const { error } = await getAdminClient().rpc('link_bm_po_delivery_receipt', {
    p_actor: actor.id, p_order: input.purchaseOrderId, p_attachment: input.attachmentId, p_receipt: input.receiptId,
    p_vendor: input.vendorId, p_bill_number: bill.invoiceNumber, p_bill_date: bill.invoiceDate,
  })
  throwDeliveryError(error)
}

export async function loadReceivedQuantities(actor: BmActor, purchaseOrderId: string): Promise<ReceivedQuantity[]> {
  await readableOrder(actor, purchaseOrderId)
  const { data, error } = await getAdminClient().rpc('bm_po_received_quantities', { p_order: purchaseOrderId })
  throwDeliveryError(error)
  return ((data ?? []) as RecordRow[]).map((row) => ({ itemId: str(row.stock_item_id), received: Number(row.received ?? 0) }))
}

/** Delivery source shown on a receipt report: which order and file the receipt came from. */
export async function receiptDeliverySource(actor: BmActor, receiptId: string) {
  const { data, error } = await getAdminClient().from('bm_po_delivery_receipts').select('purchase_order_id,attachment_id,bill_number').eq('receipt_id', receiptId).maybeSingle()
  if (error || !data) return null
  const row = data as RecordRow
  const order = await getPurchaseOrder(actor, str(row.purchase_order_id))
  if (!order || !canViewOrder(actor, order.header)) return null
  const files = await listDeliveryFiles(actor, str(row.purchase_order_id)).catch(() => [])
  const file = files.find((entry) => entry.attachmentId === str(row.attachment_id))
  return { purchaseOrderId: order.header.id, poNumber: order.header.poNumber, attachmentId: str(row.attachment_id), fileName: file?.fileName ?? null, billNumber: str(row.bill_number) }
}
