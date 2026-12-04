import 'server-only'

import type { BmActor } from '@/lib/bm/types'
import type { PoItem, PoMetric, PoStatus } from '@/lib/purchase-orders/rules'
import type { PoDocumentHeader, PoDocumentLine, PoEditorData, PoHeader, PoHistoryRow, PoTemplate } from '@/lib/purchase-orders/types'
import { HttpError } from '@/lib/server/errors'
import { getAdminClient } from '@/lib/supabase/admin'

type RecordRow = Record<string, unknown>

// Database functions raise short BM_PO_* codes; this turns them into Thai messages and HTTP statuses.
const MESSAGES: Record<string, [number, string]> = {
  BM_ACCESS_DENIED: [403, 'ไม่มีสิทธิ์ทำรายการนี้'],
  BM_PO_NOT_FOUND: [404, 'ไม่พบใบสั่งซื้อ'],
  BM_PO_NOT_EDITABLE: [409, 'ใบสั่งซื้อได้รับการยืนยันหรือยกเลิกแล้ว ไม่สามารถแก้ไขได้'],
  BM_PO_REVISION_CHANGED: [409, 'ใบสั่งซื้อถูกแก้ไขแล้ว กรุณาโหลดหน้าใหม่และตรวจสอบรายการก่อนบันทึก'],
  BM_PO_SELLER_NOT_ORDERED: [409, 'ใบสั่งซื้อนี้ถูกยกเลิกแล้ว จึงยืนยันไม่ได้'],
  BM_PO_EMPTY: [400, 'ต้องมีอย่างน้อย 1 รายการที่ยอดสั่งซื้อมากกว่า 0'],
  BM_PO_QUANTITY_INVALID: [400, 'ยอดสั่งซื้อต้องเป็นจำนวนเต็ม 0 ขึ้นไป'],
  BM_PO_LINES_INVALID: [400, 'รายการสั่งซื้อไม่ถูกต้อง · โหลดหน้าใหม่'],
  BM_PO_INPUT_INVALID: [400, 'ข้อมูลใบสั่งซื้อไม่ถูกต้อง · โหลดหน้าใหม่'],
  BM_PO_DUPLICATE_ITEM: [400, 'มีรายการซ้ำในใบสั่งซื้อ · นำรายการที่ซ้ำออก'],
  BM_PO_ITEM_NOT_FOUND: [404, 'ไม่พบรายการสินค้า · โหลดหน้าใหม่'],
  BM_PO_ITEM_INACTIVE: [409, 'มีรายการที่ปิดใช้งานแล้ว · นำออกก่อนยืนยัน'],
  BM_IDEMPOTENCY_KEY_REQUIRED: [400, 'ฟอร์มหมดอายุ · โหลดหน้าใหม่แล้วลองอีกครั้ง'],
  BM_PO_TEMPLATE_NOT_FOUND: [404, 'ไม่พบ Template'],
  BM_PO_TEMPLATE_NAME_INVALID: [400, 'ตั้งชื่อ Template 1–120 ตัวอักษร'],
  BM_PO_TEMPLATE_NAME_EXISTS: [409, 'มี Template ชื่อนี้แล้ว'],
  BM_STALE_UPDATE: [409, 'Template ถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดหน้าใหม่'],
  BM_PO_SNAPSHOT_IMMUTABLE: [409, 'ข้อมูลใบสั่งซื้อที่ยืนยันแล้วแก้ไขไม่ได้'],
  BM_PO_SELLER_SNAPSHOT_IMMUTABLE: [409, 'การยืนยันของผู้แทนขายแก้ไขไม่ได้'],
}

export function throwPoError(error: { message: string } | null): void {
  if (!error) return
  const code = Object.keys(MESSAGES).find((key) => error.message.includes(key))
  if (code) {
    const [status, message] = MESSAGES[code]
    throw new HttpError(status, message)
  }
  throw new HttpError(500, 'บันทึกใบสั่งซื้อไม่สำเร็จ กรุณาลองใหม่')
}

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await getAdminClient().rpc(name, args)
  throwPoError(error)
  return data as T
}

const str = (value: unknown) => (typeof value === 'string' ? value : '')
const nullableStr = (value: unknown) => (typeof value === 'string' && value ? value : null)
const num = (value: unknown) => Number(value ?? 0)
const nullableNum = (value: unknown) => (value === null || value === undefined ? null : Number(value))

export function isPoStaff(actor: BmActor) {
  return actor.role === 'Admin' || actor.role === 'Staff'
}

function requirePoStaff(actor: BmActor) {
  if (!isPoStaff(actor)) throw new HttpError(403, 'เฉพาะเจ้าหน้าที่ Stock (Admin/Staff) เท่านั้น')
}

// ---------------------------------------------------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------------------------------------------------

const ITEM_COLUMNS = 'id,item_code,name,catalog_no,unit,is_active'
const mapItem = (row: RecordRow): PoItem => ({
  id: str(row.id), itemCode: str(row.item_code), name: str(row.name), catalogNo: nullableStr(row.catalog_no), unit: str(row.unit), isActive: Boolean(row.is_active),
})

/** Active items, plus any already on the record (so an inactive item on a draft still shows its name). */
export async function listPoItems(extraIds: readonly string[] = []): Promise<PoItem[]> {
  const admin = getAdminClient()
  const { data, error } = await admin.from('bm_stock_items').select(ITEM_COLUMNS).eq('is_active', true).order('item_code').limit(5000)
  if (error) throw new HttpError(500, 'โหลดรายการสินค้าไม่สำเร็จ')
  const items = ((data ?? []) as RecordRow[]).map(mapItem)
  const known = new Set(items.map((item) => item.id))
  const missing = [...new Set(extraIds)].filter((id) => !known.has(id))
  if (missing.length) {
    const extra = await admin.from('bm_stock_items').select(ITEM_COLUMNS).in('id', missing)
    if (extra.error) throw new HttpError(500, 'โหลดรายการสินค้าไม่สำเร็จ')
    items.push(...((extra.data ?? []) as RecordRow[]).map(mapItem))
  }
  return items
}

/** Current 30-day issues, on-hand stock and minimum stock, computed by the database in batches. */
export async function loadPoMetrics(itemIds: readonly string[]) {
  const unique = [...new Set(itemIds)]
  const metrics: Record<string, PoMetric> = {}
  let usageEnd: string | null = null
  for (let index = 0; index < unique.length; index += 300) {
    const rows = await rpc<RecordRow[] | null>('bm_purchase_order_metrics', { p_item_ids: unique.slice(index, index + 300) })
    for (const row of rows ?? []) {
      const itemId = str(row.stock_item_id)
      metrics[itemId] = { itemId, issued30d: num(row.issued_30d), stockBalance: num(row.stock_balance), minimumStock: num(row.minimum_stock) }
      usageEnd ??= str(row.usage_end) || null
    }
  }
  return { metrics, usageEnd: usageEnd ?? new Date().toISOString() }
}

export async function listPoTemplates(): Promise<PoTemplate[]> {
  const admin = getAdminClient()
  const [headers, lines] = await Promise.all([
    admin.from('bm_purchase_order_templates').select('id,name,created_by,updated_at').order('name').limit(500),
    admin.from('bm_purchase_order_template_lines').select('template_id,stock_item_id,display_order').order('template_id').order('display_order').limit(20000),
  ])
  if (headers.error || lines.error) throw new HttpError(500, 'โหลด Template ไม่สำเร็จ')
  const byTemplate = new Map<string, string[]>()
  for (const line of (lines.data ?? []) as RecordRow[]) {
    const id = str(line.template_id)
    byTemplate.set(id, [...(byTemplate.get(id) ?? []), str(line.stock_item_id)])
  }
  return ((headers.data ?? []) as RecordRow[]).map((row) => ({
    id: str(row.id), name: str(row.name), createdBy: str(row.created_by), updatedAt: str(row.updated_at), itemIds: byTemplate.get(str(row.id)) ?? [],
  }))
}

export async function getPoEditorData(extraItemIds: readonly string[] = []): Promise<PoEditorData> {
  const [items, templates] = await Promise.all([listPoItems(extraItemIds), listPoTemplates()])
  const { metrics, usageEnd } = await loadPoMetrics(items.map((item) => item.id))
  return { items, metrics, metricsAt: usageEnd, templates }
}

const HEADER_COLUMNS = 'id,po_number,status,template_id,template_name_snapshot,created_by,created_by_name,created_at,updated_at,confirmed_at,usage_period_start,usage_period_end,acknowledged_at,acknowledged_by,acknowledged_by_name'

function mapHeader(row: RecordRow): PoHeader {
  return {
    id: str(row.id), poNumber: nullableStr(row.po_number), status: str(row.status) as PoStatus,
    templateId: nullableStr(row.template_id), templateName: nullableStr(row.template_name_snapshot),
    createdBy: str(row.created_by), createdByName: str(row.created_by_name), createdAt: str(row.created_at), updatedAt: str(row.updated_at),
    confirmedAt: nullableStr(row.confirmed_at), usagePeriodStart: nullableStr(row.usage_period_start), usagePeriodEnd: nullableStr(row.usage_period_end),
    acknowledgedAt: nullableStr(row.acknowledged_at), acknowledgedBy: nullableStr(row.acknowledged_by), acknowledgedByName: nullableStr(row.acknowledged_by_name),
  }
}

/** Drafts belong to their creator; a SalesRep sees confirmed and cancelled orders only. */
export function canViewOrder(actor: BmActor, header: Pick<PoHeader, 'status' | 'createdBy'>) {
  if (header.status === 'draft') return isPoStaff(actor) && header.createdBy === actor.id
  return isPoStaff(actor) || actor.role === 'SalesRep'
}

export async function getPurchaseOrder(actor: BmActor, id: string): Promise<{ header: PoDocumentHeader; lines: PoDocumentLine[] } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const admin = getAdminClient()
  const { data, error } = await admin.from('bm_purchase_orders')
    .select(`${HEADER_COLUMNS},signer_name_snapshot,signature_png_snapshot,acknowledged_signature_png_snapshot,order_revision`).eq('id', id).maybeSingle()
  if (error) throw new HttpError(500, 'โหลดใบสั่งซื้อไม่สำเร็จ')
  if (!data) return null
  const row = data as RecordRow
  const header: PoDocumentHeader = {
    ...mapHeader(row), signerName: nullableStr(row.signer_name_snapshot), signaturePng: nullableStr(row.signature_png_snapshot),
    sellerSignaturePng: nullableStr(row.acknowledged_signature_png_snapshot), orderRevision: num(row.order_revision),
  }
  if (!canViewOrder(actor, header)) return null
  const lines = await admin.from('bm_purchase_order_lines')
    .select('id,stock_item_id,display_order,order_quantity,item_code_snapshot,item_name_snapshot,catalog_no_snapshot,unit_snapshot,issued_30d_snapshot,stock_balance_snapshot,minimum_stock_snapshot')
    .eq('purchase_order_id', id).order('display_order').limit(1000)
  if (lines.error) throw new HttpError(500, 'โหลดใบสั่งซื้อไม่สำเร็จ')
  return {
    header,
    lines: ((lines.data ?? []) as RecordRow[]).map((line) => ({
      id: str(line.id), itemId: str(line.stock_item_id), displayOrder: num(line.display_order), orderQuantity: num(line.order_quantity),
      itemCode: nullableStr(line.item_code_snapshot), itemName: nullableStr(line.item_name_snapshot), catalogNo: nullableStr(line.catalog_no_snapshot),
      unit: nullableStr(line.unit_snapshot), issued30d: nullableNum(line.issued_30d_snapshot), stockBalance: nullableNum(line.stock_balance_snapshot),
      minimumStock: nullableNum(line.minimum_stock_snapshot),
    })),
  }
}

export async function listMyDrafts(actor: BmActor): Promise<PoHeader[]> {
  if (!isPoStaff(actor)) return []
  const { data, error } = await getAdminClient().from('bm_purchase_orders').select(HEADER_COLUMNS)
    .eq('status', 'draft').eq('created_by', actor.id).order('updated_at', { ascending: false }).limit(20)
  if (error) throw new HttpError(500, 'โหลดฉบับร่างไม่สำเร็จ')
  return ((data ?? []) as RecordRow[]).map(mapHeader)
}

export async function listPurchaseOrderHistory(actor: BmActor): Promise<PoHistoryRow[]> {
  const admin = getAdminClient()
  let query = admin.from('bm_purchase_orders').select(HEADER_COLUMNS).order('created_at', { ascending: false }).limit(2000)
  query = isPoStaff(actor) ? query.or(`status.neq.draft,created_by.eq.${actor.id}`) : query.neq('status', 'draft')
  const { data, error } = await query
  if (error) throw new HttpError(500, 'โหลดประวัติใบสั่งซื้อไม่สำเร็จ')
  const headers = ((data ?? []) as RecordRow[]).map(mapHeader).filter((header) => canViewOrder(actor, header))
  const counts = new Map<string, number>()
  for (let index = 0; index < headers.length; index += 200) {
    const ids = headers.slice(index, index + 200).map((header) => header.id)
    const lines = await admin.from('bm_purchase_order_lines').select('purchase_order_id,order_quantity').in('purchase_order_id', ids).gt('order_quantity', 0).limit(20000)
    if (lines.error) throw new HttpError(500, 'โหลดประวัติใบสั่งซื้อไม่สำเร็จ')
    for (const line of (lines.data ?? []) as RecordRow[]) counts.set(str(line.purchase_order_id), (counts.get(str(line.purchase_order_id)) ?? 0) + 1)
  }
  return headers.map((header) => ({ ...header, itemCount: counts.get(header.id) ?? 0 }))
}

/** What the current user may do with a confirmed order. */
export function orderPermissions(actor: BmActor, header: PoDocumentHeader) {
  const owner = header.createdBy === actor.id
  return {
    canEdit: isPoStaff(actor) && header.status === 'ordered' && !header.acknowledgedAt && (owner || actor.role === 'Admin'),
    canCancel: isPoStaff(actor) && header.status === 'ordered' && (owner || actor.role === 'Admin'),
    canSellerConfirm: actor.role === 'SalesRep' && header.status === 'ordered' && !header.acknowledgedAt,
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Writes (every rule is enforced again in the database)
// ---------------------------------------------------------------------------------------------------------------------

export type SaveOrderInput = {
  id?: string | null
  clientKey: string
  templateId?: string | null
  confirm: boolean
  useSavedSignature: boolean
  expectedRevision?: number
  lines: { itemId: string; quantity: number }[]
}
export type SaveOrderResult = { id: string; status: PoStatus; poNumber: string | null; already: boolean; orderRevision: number }

export async function savePurchaseOrder(actor: BmActor, input: SaveOrderInput): Promise<SaveOrderResult> {
  requirePoStaff(actor)
  const revising = input.expectedRevision !== undefined
  if (revising && (!input.id || !input.confirm)) throw new HttpError(400, 'ข้อมูลการแก้ไขไม่ถูกต้อง · โหลดหน้าใหม่')
  const payload: Record<string, unknown> = {
    id: input.id ?? null, client_key: input.clientKey, template_id: input.templateId ?? null, confirm: input.confirm,
    // The database attaches the actor's own saved signature only on JSON true.
    use_saved_signature: input.confirm && input.useSavedSignature === true,
    lines: input.lines.map((line) => ({ stock_item_id: line.itemId, order_quantity: line.quantity })),
  }
  if (revising) payload.expected_revision = input.expectedRevision
  const data = await rpc<RecordRow>(revising ? 'revise_bm_purchase_order' : 'save_bm_purchase_order', { p_actor: actor.id, p_data: payload })
  return { id: str(data.id), status: str(data.status) as PoStatus, poNumber: nullableStr(data.po_number), already: data.already === true, orderRevision: num(data.order_revision) }
}

export async function deletePurchaseOrderDraft(actor: BmActor, id: string) {
  requirePoStaff(actor)
  await rpc('delete_bm_purchase_order_draft', { p_actor: actor.id, p_id: id })
}

export async function cancelPurchaseOrder(actor: BmActor, id: string) {
  requirePoStaff(actor)
  await rpc('cancel_bm_purchase_order', { p_actor: actor.id, p_id: id })
}

export async function confirmPurchaseOrderAsSeller(actor: BmActor, id: string, expectedRevision: number) {
  if (actor.role !== 'SalesRep') throw new HttpError(403, 'เฉพาะบัญชีผู้แทนขายเท่านั้นที่ยืนยันใบสั่งซื้อได้')
  // Same as CHEM-IMMUNO: the representative's saved signature is used when they have one.
  const data = await rpc<RecordRow>('confirm_bm_purchase_order_as_seller', { p_actor: actor.id, p_id: id, p_use_saved_signature: true, p_expected_revision: expectedRevision })
  return { acknowledgedAt: str(data.acknowledged_at), acknowledgedByName: str(data.acknowledged_by_name), signed: data.signed === true }
}

export async function savePurchaseOrderTemplate(actor: BmActor, input: { id?: string | null; name: string; itemIds: string[]; expectedUpdatedAt?: string | null }) {
  requirePoStaff(actor)
  const payload: Record<string, unknown> = { id: input.id ?? null, name: input.name.trim(), stock_item_ids: input.itemIds }
  if (input.expectedUpdatedAt) payload.expected_updated_at = input.expectedUpdatedAt
  return str(await rpc<string>('save_bm_purchase_order_template', { p_actor: actor.id, p_data: payload }))
}

export async function deletePurchaseOrderTemplate(actor: BmActor, id: string) {
  requirePoStaff(actor)
  await rpc('delete_bm_purchase_order_template', { p_actor: actor.id, p_id: id })
}
