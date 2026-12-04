import 'server-only'

import { createHash } from 'node:crypto'
import type { BmActor } from '@/lib/bm/types'
import { parseSupplierBillTable } from '@/lib/receiving/supplier-bill'
import { buildImportCandidates, conflictReasons, type ImportDisposition, type NewItemFields } from '@/lib/stock/item-import'
import { HttpError } from '@/lib/server/errors'
import { readSupplierBillTable } from '@/lib/server/supplier-bill-xlsx'
import { approvedSupplierCodeAliases } from '@/lib/server/supplier-codes'
import { getAdminClient } from '@/lib/supabase/admin'

type RecordRow = Record<string, unknown>
const str = (value: unknown) => (typeof value === 'string' ? value : '')
const nullableStr = (value: unknown) => (typeof value === 'string' && value ? value : null)
export const ITEM_IMPORT_MAX_BYTES = 2 * 1024 * 1024

const MESSAGES: Record<string, [number, string]> = {
  BM_ACCESS_DENIED: [403, 'เฉพาะ Admin หรือ Staff เท่านั้น'],
  BM_VENDOR_NOT_FOUND: [404, 'ไม่พบ Vendor ที่ใช้งานอยู่'],
  BM_ITEM_INPUT_INVALID: [400, 'ข้อมูลสินค้าไม่ครบหรือไม่ถูกต้อง'],
  BM_ITEM_CATEGORY_INVALID: [400, 'หมวดสินค้าไม่ถูกต้องหรือปิดใช้งานแล้ว'],
  BM_ITEM_IMPORT_INVALID: [400, 'ข้อมูลนำเข้าไม่ถูกต้อง · โหลดหน้าใหม่'],
  BM_ITEM_IMPORT_PREVIEW_OPEN: [409, 'มีรอบนำเข้าที่รอตรวจทานอยู่แล้ว · ยืนยันหรือยกเลิกรอบเดิมก่อน'],
  BM_ITEM_IMPORT_STATE_INVALID: [409, 'รอบนำเข้านี้ยืนยันหรือยกเลิกไปแล้ว · โหลดหน้าใหม่'],
  BM_ITEM_IMPORT_EDIT_MISSING: [400, 'กรอกข้อมูลรายการที่จะสร้างใหม่ให้ครบทุกแถว หรือเลือก “ไม่สร้าง”'],
  BM_ITEM_IMPORT_IMMUTABLE: [409, 'รอบนำเข้าที่ยืนยันแล้วแก้ไขไม่ได้'],
  ...Object.fromEntries(Object.entries(conflictReasons).map(([code, message]) => [code, [409, message] as [number, string]])),
}

function throwImportError(error: { message: string } | null): void {
  if (!error) return
  const code = Object.keys(MESSAGES).find((key) => error.message.includes(key))
  if (code) {
    const [status, message] = MESSAGES[code]
    throw new HttpError(status, message)
  }
  throw new HttpError(500, 'นำเข้าทะเบียนสินค้าไม่สำเร็จ กรุณาลองใหม่')
}

function requireStockStaff(actor: BmActor) {
  if (actor.role !== 'Admin' && actor.role !== 'Staff') throw new HttpError(403, MESSAGES.BM_ACCESS_DENIED[1])
}

function itemPayload(fields: NewItemFields) {
  return {
    item_code: fields.itemCode.trim(), name: fields.name.trim(), category_id: fields.categoryId, unit: fields.unit.trim(),
    minimum_stock: fields.minimumStock, expiry_warning_days: fields.expiryWarningDays, track_lot: fields.trackLot, track_expiry: fields.trackExpiry,
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// A. Receiving: create one item from an unmatched Bill row
// ---------------------------------------------------------------------------------------------------------------------
export async function createItemFromSupplierRow(actor: BmActor, input: NewItemFields & { vendorId: string; rdthCode: string; materialNo: string; description: string }) {
  requireStockStaff(actor)
  const { data, error } = await getAdminClient().rpc('create_bm_item_from_supplier', {
    p_actor: actor.id, p_vendor: input.vendorId,
    p_data: { ...itemPayload(input), rdth_code: input.rdthCode.trim(), material_no: input.materialNo.trim(), description: input.description.trim() },
  })
  throwImportError(error)
  return str(data)
}

// ---------------------------------------------------------------------------------------------------------------------
// B. Staged import of a whole Bill file
// ---------------------------------------------------------------------------------------------------------------------
export type ItemImportRow = {
  id: string
  lineNo: number
  excelRows: number[]
  rdthCode: string
  materialNo: string
  description: string
  disposition: ImportDisposition
  stockItemId: string | null
  stockItemLabel: string | null
  details: string | null
  createdItemId: string | null
}
export type ItemImportBatch = {
  id: string
  vendorId: string
  vendorName: string
  fileName: string
  billNumber: string
  billDate: string
  status: 'preview' | 'applied' | 'cancelled'
  rowCount: number
  stagedByName: string
  stagedAt: string
  appliedAt: string | null
  cancelledAt: string | null
  createdCount: number
}
export type ItemImportWorkspace = {
  vendors: { id: string; code: string; name: string }[]
  categories: { id: string; name: string }[]
  preview: (ItemImportBatch & { rows: ItemImportRow[] }) | null
  history: ItemImportBatch[]
}

export async function getItemImportWorkspace(actor: BmActor): Promise<ItemImportWorkspace> {
  requireStockStaff(actor)
  const admin = getAdminClient()
  const [vendors, categories, batches] = await Promise.all([
    admin.from('bm_vendors').select('id,code,name').eq('is_active', true).order('name'),
    admin.from('bm_stock_categories').select('id,name').eq('is_active', true).order('name'),
    admin.from('bm_item_import_batches').select('*').order('staged_at', { ascending: false }).limit(30),
  ])
  if (vendors.error || categories.error || batches.error) throw new HttpError(500, 'โหลดข้อมูลนำเข้าไม่สำเร็จ')
  const batchRows = (batches.data ?? []) as RecordRow[]
  const userIds = [...new Set(batchRows.map((row) => str(row.staged_by)))]
  const [users, rows] = await Promise.all([
    userIds.length ? admin.from('nipt_users').select('id,display_name').in('id', userIds) : Promise.resolve({ data: [], error: null }),
    batchRows.length ? admin.from('bm_item_import_rows').select('*').in('batch_id', batchRows.map((row) => str(row.id))).order('line_no').limit(20000) : Promise.resolve({ data: [], error: null }),
  ])
  if (users.error || rows.error) throw new HttpError(500, 'โหลดข้อมูลนำเข้าไม่สำเร็จ')
  const vendorList = ((vendors.data ?? []) as RecordRow[]).map((row) => ({ id: str(row.id), code: str(row.code), name: str(row.name) }))
  const names = new Map(((users.data ?? []) as RecordRow[]).map((row) => [str(row.id), str(row.display_name)]))
  const allRows = (rows.data ?? []) as RecordRow[]
  const itemIds = [...new Set(allRows.map((row) => nullableStr(row.stock_item_id)).filter((id): id is string => Boolean(id)))]
  const items = itemIds.length ? await admin.from('bm_stock_items').select('id,item_code,name').in('id', itemIds) : { data: [], error: null }
  if (items.error) throw new HttpError(500, 'โหลดข้อมูลนำเข้าไม่สำเร็จ')
  const itemLabels = new Map(((items.data ?? []) as RecordRow[]).map((row) => [str(row.id), `${str(row.item_code)} · ${str(row.name)}`]))

  const mapBatch = (row: RecordRow): ItemImportBatch => ({
    id: str(row.id), vendorId: str(row.vendor_id), vendorName: vendorList.find((vendor) => vendor.id === str(row.vendor_id))?.name ?? '—',
    fileName: str(row.source_filename), billNumber: str(row.bill_number), billDate: str(row.bill_date), status: str(row.status) as ItemImportBatch['status'],
    rowCount: Number(row.row_count ?? 0), stagedByName: names.get(str(row.staged_by)) ?? '—', stagedAt: str(row.staged_at),
    appliedAt: nullableStr(row.applied_at), cancelledAt: nullableStr(row.cancelled_at),
    createdCount: allRows.filter((line) => str(line.batch_id) === str(row.id) && line.created_item_id).length,
  })
  const previewRow = batchRows.find((row) => str(row.status) === 'preview')
  const preview = previewRow ? {
    ...mapBatch(previewRow),
    rows: allRows.filter((line) => str(line.batch_id) === str(previewRow.id)).map((line): ItemImportRow => ({
      id: str(line.id), lineNo: Number(line.line_no), excelRows: (line.excel_rows as number[] | null) ?? [], rdthCode: str(line.rdth_code),
      materialNo: str(line.material_no), description: str(line.description), disposition: str(line.disposition) as ImportDisposition,
      stockItemId: nullableStr(line.stock_item_id), stockItemLabel: itemLabels.get(str(line.stock_item_id)) ?? null,
      details: nullableStr(line.details) ? conflictReasons[str(line.details)] ?? str(line.details) : null, createdItemId: nullableStr(line.created_item_id),
    })),
  } : null
  return {
    vendors: vendorList.map(({ id, code, name }) => ({ id, code, name })),
    categories: ((categories.data ?? []) as RecordRow[]).map((row) => ({ id: str(row.id), name: str(row.name) })),
    preview,
    history: batchRows.filter((row) => str(row.status) !== 'preview').map(mapBatch),
  }
}

/** Parses the Bill with the receiving importer and stages one candidate per product. Writes no item yet. */
export async function stageItemImport(actor: BmActor, vendorId: string, file: File) {
  requireStockStaff(actor)
  if (!file.name.toLowerCase().endsWith('.xlsx') || file.size === 0 || file.size > ITEM_IMPORT_MAX_BYTES)
    throw new HttpError(400, 'กรุณาเลือกไฟล์ Bill (.xlsx) ขนาดไม่เกิน 2 MB')
  const bytes = await file.arrayBuffer()
  const parsed = parseSupplierBillTable(await readSupplierBillTable(bytes))
  if (!parsed.ok) throw new HttpError(400, parsed.message)
  const admin = getAdminClient()
  const [{ data: items, error }, aliases] = await Promise.all([
    admin.from('bm_stock_items').select('id,item_code,catalog_no').eq('is_active', true),
    approvedSupplierCodeAliases(vendorId),
  ])
  if (error) throw new HttpError(500, 'โหลดทะเบียนสินค้าไม่สำเร็จ')
  const candidates = buildImportCandidates(parsed.bill.rows, ((items ?? []) as RecordRow[]).map((row) => ({ id: str(row.id), itemCode: str(row.item_code), catalogNo: nullableStr(row.catalog_no) })), aliases)
  const { data, error: stageError } = await admin.rpc('stage_bm_item_import', {
    p_actor: actor.id, p_vendor: vendorId,
    p_file: { filename: file.name.slice(0, 255), sha256: createHash('sha256').update(Buffer.from(bytes)).digest('hex'), bill_number: parsed.bill.invoiceNumber, bill_date: parsed.bill.invoiceDate },
    p_rows: candidates.map((candidate) => ({
      rdth_code: candidate.rdthCode, material_no: candidate.materialNo, description: candidate.description, excel_rows: candidate.excelRows,
      match_status: candidate.matchStatus, stock_item_id: candidate.stockItemId, details: candidate.details,
    })),
  })
  throwImportError(stageError)
  return str(data)
}

export async function applyItemImport(actor: BmActor, batchId: string, edits: (NewItemFields & { rowId: string; skip: boolean })[]) {
  requireStockStaff(actor)
  const { data, error } = await getAdminClient().rpc('apply_bm_item_import', {
    p_actor: actor.id, p_batch: batchId,
    p_edits: edits.map((edit) => ({ row_id: edit.rowId, skip: edit.skip, ...itemPayload(edit) })),
  })
  throwImportError(error)
  return Number(data ?? 0)
}

export async function cancelItemImport(actor: BmActor, batchId: string) {
  requireStockStaff(actor)
  const { error } = await getAdminClient().rpc('cancel_bm_item_import', { p_actor: actor.id, p_batch: batchId })
  throwImportError(error)
}
