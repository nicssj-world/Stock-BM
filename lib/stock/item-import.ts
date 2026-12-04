// Item Master import from a supplier Bill (CHEM-IMMUNO incremental import, adapted to the 9-column Bill format).
import { matchSupplierBillRow, normalizeSupplierCode, type SupplierBillItem, type SupplierBillRow, type SupplierCodeAlias } from '@/lib/receiving/supplier-bill'

export type ImportMatchStatus = 'matched' | 'missing' | 'conflict' | 'duplicate'
export type ImportDisposition = 'New' | 'Existing' | 'Conflict' | 'Duplicate in file'

export type ImportCandidate = {
  rdthCode: string
  materialNo: string
  description: string
  excelRows: number[]
  matchStatus: ImportMatchStatus
  stockItemId: string | null
  details: string | null
}

/**
 * One candidate per product (RDTH + Material) in the Bill; LOT rows of the same product are merged.
 * A code that appears with two different partners in the same file is ambiguous: every such product
 * is marked as a duplicate, never guessed.
 */
export function buildImportCandidates(rows: readonly SupplierBillRow[], items: readonly SupplierBillItem[], aliases: readonly SupplierCodeAlias[] = []): ImportCandidate[] {
  const groups = new Map<string, { row: SupplierBillRow; excelRows: number[] }>()
  for (const row of rows) {
    const key = `${normalizeSupplierCode(row.rdthCode)}|${normalizeSupplierCode(row.materialNo)}`
    const group = groups.get(key)
    if (group) group.excelRows.push(row.excelRow)
    else groups.set(key, { row, excelRows: [row.excelRow] })
  }
  const partners = (index: 0 | 1) => {
    const map = new Map<string, Set<string>>()
    for (const key of groups.keys()) {
      const parts = key.split('|')
      map.set(parts[index], (map.get(parts[index]) ?? new Set()).add(parts[1 - index]))
    }
    return map
  }
  const byRdth = partners(0)
  const byMaterial = partners(1)
  return [...groups.entries()].map(([key, { row, excelRows }]) => {
    const [rdth, material] = key.split('|')
    const base = { rdthCode: row.rdthCode.trim(), materialNo: row.materialNo.trim(), description: row.description.trim(), excelRows }
    if ((byRdth.get(rdth)?.size ?? 0) > 1) return { ...base, matchStatus: 'duplicate', stockItemId: null, details: `RDTH ${row.rdthCode} มีหลาย Material No. ในไฟล์เดียวกัน` }
    if ((byMaterial.get(material)?.size ?? 0) > 1) return { ...base, matchStatus: 'duplicate', stockItemId: null, details: `Material ${row.materialNo} มีหลาย RDTH Code ในไฟล์เดียวกัน` }
    const match = matchSupplierBillRow(row, items, aliases)
    if (match.status === 'matched') return { ...base, matchStatus: 'matched', stockItemId: match.itemId, details: null }
    if (match.status === 'conflict') return { ...base, matchStatus: 'conflict', stockItemId: null, details: 'รหัสชี้ไปหลายสินค้าในทะเบียน' }
    return { ...base, matchStatus: 'missing', stockItemId: null, details: null }
  })
}

export const dispositionLabels: Record<ImportDisposition, string> = {
  New: 'สร้างใหม่',
  Existing: 'มีในทะเบียนแล้ว · ข้าม',
  Conflict: 'ข้อมูลชน · ต้องจัดการเอง',
  'Duplicate in file': 'รหัสซ้ำในไฟล์',
}

/** Thai reasons for the database conflict codes stored on a row or raised on apply. */
export const conflictReasons: Record<string, string> = {
  BM_ITEM_CODE_TAKEN: 'รหัสสินค้านี้มีในทะเบียนแล้ว',
  BM_ITEM_NAME_TAKEN: 'มีสินค้าชื่อเดียวกันในทะเบียนแล้ว · ให้ผูกกับสินค้าเดิมแทน',
  BM_ITEM_SUPPLIER_CODE_TAKEN: 'RDTH หรือ Material นี้เป็นรหัสของสินค้าอื่นแล้ว · ให้ผูกกับสินค้าเดิมแทน',
}

export type NewItemFields = {
  itemCode: string
  name: string
  categoryId: string
  unit: string
  minimumStock: number
  expiryWarningDays: number
  trackLot: boolean
  trackExpiry: boolean
}

/** Same limits as the Admin item form and the database function. Returns a Thai message or null. */
export function newItemProblem(fields: NewItemFields): string | null {
  if (!fields.itemCode.trim() || fields.itemCode.trim().length > 80) return 'รหัสสินค้า 1–80 ตัวอักษร'
  if (!fields.name.trim() || fields.name.trim().length > 180) return 'ชื่อสินค้า 1–180 ตัวอักษร'
  if (!fields.categoryId) return 'เลือกหมวดสินค้า'
  if (!fields.unit.trim() || fields.unit.trim().length > 40) return 'หน่วย 1–40 ตัวอักษร'
  if (!Number.isFinite(fields.minimumStock) || fields.minimumStock < 0) return 'ค่าขั้นต่ำต้องเป็น 0 ขึ้นไป'
  if (!Number.isInteger(fields.expiryWarningDays) || fields.expiryWarningDays < 0 || fields.expiryWarningDays > 3650) return 'วันเตือนหมดอายุ 0–3650 วัน'
  if (fields.trackExpiry && !fields.trackLot) return 'ติดตามวันหมดอายุได้เมื่อติดตาม Lot ด้วย'
  return null
}
