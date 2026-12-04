import ExcelJS from 'exceljs'
import { describe, expect, it, vi } from 'vitest'
import { purchaseOrderFilename } from '@/lib/purchase-orders/rules'
import type { PoDocumentLine } from '@/lib/purchase-orders/types'

vi.mock('server-only', () => ({}))
const { buildPurchaseOrderWorkbook, PO_WORKBOOK_HEADERS } = await import('@/lib/server/purchase-order-workbook')

// Ported from CHEM-IMMUNO-QMS tests/inventory/purchase-order-workbook.test.ts.
describe('purchase order workbook', () => {
  it('round-trips saved values, formatting and plain text', async () => {
    const header = { poNumber: 'PO-2569-0001', confirmedAt: '2026-12-01T10:00:00Z', createdByName: 'ชื่อผู้สร้าง', signerName: 'ชื่อผู้สั่งซื้อ', templateName: '=1+1' }
    const line: PoDocumentLine = {
      id: '1', itemId: 'i1', displayOrder: 0, orderQuantity: 2, itemCode: '=1+1', itemName: 'สินค้าทดสอบ'.repeat(20), catalogNo: 'CAT-01',
      unit: 'kit', issued30d: 1.125, stockBalance: 0.5, minimumStock: 0,
    }
    const input = [line, { ...line, id: '2', orderQuantity: 0 }, { ...line, id: '3', orderQuantity: 6, minimumStock: 1.25 }]
    const saved = structuredClone(input)
    const bytes = await buildPurchaseOrderWorkbook(header, input)
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(bytes)
    const sheet = book.getWorksheet('ใบสั่งซื้อ')!
    expect(purchaseOrderFilename(header.poNumber)).toBe('ใบสั่งซื้อ-PO-2569-0001.xlsx')
    expect(sheet.getCell('A6').value).toBe('ผู้สั่งซื้อ: ชื่อผู้สั่งซื้อ')
    expect(sheet.getCell('A7').type).toBe(ExcelJS.ValueType.String)
    expect(sheet.getRow(9).values).toEqual([, ...PO_WORKBOOK_HEADERS])
    expect(sheet.rowCount).toBe(11)
    expect(sheet.getRow(10).values).toEqual([, 1, `=1+1 · ${line.itemName}\nCat. No. CAT-01`, 1.125, 0.5, 0, 2, 'kit'])
    expect(sheet.getCell('B10').type).toBe(ExcelJS.ValueType.String)
    expect(sheet.getCell('E11').value).toBe(1.25)
    expect(sheet.getCell('A11').value).toBe(2)
    for (const cell of ['F9', 'F10', 'F11']) expect(sheet.getCell(cell).font.bold).toBe(true)
    expect(sheet.pageSetup.printArea).toBe('A1:G11')
    expect(sheet.pageSetup.printTitlesRow).toBe('9:9')
    expect(sheet.getImages()).toHaveLength(0)
    expect(input).toEqual(saved)
  })
})
