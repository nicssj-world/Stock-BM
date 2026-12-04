// Pure purchase-order rules, ported from CHEM-IMMUNO-QMS src/lib/purchase-orders.ts.
// Owner decision (CHEM): the starting order quantity IS the reorder point, never "ROP − stock".
// Stock-BM's reorder point is the item's minimum stock (bm_stock_items.minimum_stock).

export type PoItem = { id: string; itemCode: string; name: string; catalogNo: string | null; unit: string; isActive: boolean }
export type PoMetric = { itemId: string; issued30d: number; stockBalance: number; minimumStock: number }
export type PoLine = { itemId: string; quantity: string; edited: boolean }
export type PoStatus = 'draft' | 'ordered' | 'cancelled'

export const PO_MAX_LINES = 500
export const PO_MAX_QUANTITY = 10_000_000

export const poStatusLabels: Record<PoStatus, string> = { draft: 'ฉบับร่าง', ordered: 'สั่งซื้อแล้ว', cancelled: 'ยกเลิก' }

export function purchaseOrderFilename(number: string) {
  return `ใบสั่งซื้อ-${number}.xlsx`
}

/** Minimum stock as the default; a fractional minimum is rounded up to a whole unit. */
export function defaultOrderQuantity(minimum: number | null | undefined): number | null {
  if (minimum === null || minimum === undefined || !Number.isFinite(minimum)) return null
  return Math.max(0, Math.ceil(minimum - 1e-9))
}

export type OrderQuantityParse = { ok: true; value: number } | { ok: false; message: string }
/** Whole units, zero allowed; empty is "not filled in", never a silent 0. */
export function parseOrderQuantity(raw: string): OrderQuantityParse {
  const text = raw.trim().replace(/,/g, '')
  if (!text) return { ok: false, message: 'กรอกยอดสั่งซื้อ (กรอก 0 ได้)' }
  if (!/^\d+$/.test(text)) return { ok: false, message: 'ยอดสั่งซื้อต้องเป็นจำนวนเต็ม 0 ขึ้นไป' }
  const value = Number(text)
  if (value > PO_MAX_QUANTITY) return { ok: false, message: 'ยอดสั่งซื้อมากเกินไป' }
  return { ok: true, value }
}

export function stepOrderQuantity(raw: string, delta: 1 | -1) {
  const parsed = parseOrderQuantity(raw)
  return String(Math.max(0, (parsed.ok ? parsed.value : 0) + delta))
}

/** A new line starts at the minimum stock; with no number the user fills it in. */
export function newLine(itemId: string, metric: PoMetric | undefined): PoLine {
  const quantity = defaultOrderQuantity(metric?.minimumStock ?? null)
  return { itemId, quantity: quantity === null ? '' : String(quantity), edited: false }
}

/** Reloading numbers keeps every quantity the user set; only untouched empty lines pick up a number. */
export function refreshLines(lines: readonly PoLine[], metrics: ReadonlyMap<string, PoMetric>): PoLine[] {
  return lines.map((line) => {
    if (line.edited || line.quantity !== '') return line
    const quantity = defaultOrderQuantity(metrics.get(line.itemId)?.minimumStock ?? null)
    return quantity === null ? line : { ...line, quantity: String(quantity) }
  })
}

export function addItems(lines: readonly PoLine[], itemIds: readonly string[], metrics: ReadonlyMap<string, PoMetric>) {
  const seen = new Set(lines.map((line) => line.itemId))
  const added = itemIds.filter((id) => !seen.has(id) && (seen.add(id), true)).map((id) => newLine(id, metrics.get(id)))
  return [...lines, ...added]
}

export function belowMinimum(stock: number, minimum: number) {
  return stock <= minimum
}

export function validateLines(lines: readonly PoLine[]) {
  const problems = new Map<string, string>()
  for (const line of lines) {
    const parsed = parseOrderQuantity(line.quantity)
    if (!parsed.ok) problems.set(line.itemId, parsed.message)
  }
  return problems
}

export function orderedLineCount(lines: readonly PoLine[]) {
  return lines.filter((line) => {
    const parsed = parseOrderQuantity(line.quantity)
    return parsed.ok && parsed.value > 0
  }).length
}

/** The printed order lists lines with a quantity above 0; zero lines stay in the saved order for reference. */
export function printableLines<T extends { orderQuantity: number }>(lines: readonly T[]) {
  return lines.filter((line) => line.orderQuantity > 0)
}

export function normalize(value: string) {
  return value.normalize('NFC').toLocaleLowerCase('th-TH').replace(/\s+/g, ' ').trim()
}

export function matchesItem(item: Pick<PoItem, 'itemCode' | 'name' | 'catalogNo'>, query: string) {
  const needle = normalize(query)
  if (!needle) return true
  const hay = normalize(`${item.itemCode} ${item.name} ${item.catalogNo ?? ''}`)
  return needle.split(' ').every((part) => hay.includes(part))
}

/** Search lists every matching active item not yet chosen. */
export function searchItems(items: readonly PoItem[], chosen: ReadonlySet<string>, query: string) {
  if (!query.trim()) return []
  return items.filter((item) => item.isActive && !chosen.has(item.id) && matchesItem(item, query))
}

export type ReceivedQuantity = { itemId: string; received: number }
export type ReceivingProgressRow = { itemId: string; ordered: number; received: number; outstanding: number; over: boolean }

/** Ordered against net received (reversals already removed by the database), per item with a quantity above 0. */
export function receivingProgress(lines: readonly { itemId: string; orderQuantity: number }[], received: readonly ReceivedQuantity[]) {
  const byItem = new Map(received.map((row) => [row.itemId, row.received]))
  const rows: ReceivingProgressRow[] = lines.filter((line) => line.orderQuantity > 0).map((line) => {
    const actual = byItem.get(line.itemId) ?? 0
    return { itemId: line.itemId, ordered: line.orderQuantity, received: actual, outstanding: Math.max(0, line.orderQuantity - actual), over: actual > line.orderQuantity }
  })
  const complete = rows.filter((row) => row.received >= row.ordered).length
  const label = rows.length && complete === rows.length ? 'รับครบ' : rows.some((row) => row.received > 0) ? 'รับเข้าบางส่วน' : 'รอรับเข้า'
  return { rows, complete, label }
}
