import 'server-only'
import ExcelJS from 'exceljs'
import { formatThaiDate } from '@/lib/bm/thai-date'
import { printableLines } from '@/lib/purchase-orders/rules'
import type { PoDocumentHeader, PoDocumentLine } from '@/lib/purchase-orders/types'

// Layout ported from CHEM-IMMUNO-QMS src/lib/purchase-order-workbook.ts (7 columns, header row 9).
export const PO_WORKBOOK_HEADERS = ['ลำดับ', 'รายการ', 'ยอดเบิก 30 วัน', 'ยอดคงเหลือ', 'จำนวนขั้นต่ำ (Minimum)', 'ยอดสั่งซื้อ', 'หน่วยนับ'] as const
export const PO_WORKBOOK_HEADER_ROW = 9

type WorkbookHeader = Pick<PoDocumentHeader, 'poNumber' | 'confirmedAt' | 'createdByName' | 'signerName' | 'templateName'>

export async function buildPurchaseOrderWorkbook(header: WorkbookHeader, lines: readonly PoDocumentLine[]) {
  const workbook = new ExcelJS.Workbook()
  const headerRow = PO_WORKBOOK_HEADER_ROW
  const sheet = workbook.addWorksheet('ใบสั่งซื้อ', {
    views: [{ state: 'frozen', ySplit: headerRow }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  })
  sheet.columns = [10, 58, 20, 17, 24, 17, 15].map((width) => ({ width }))
  const metadata = [
    'กลุ่มงานเทคนิคการแพทย์ โรงพยาบาลชลบุรี',
    'Molecular-CBH',
    'ใบสั่งซื้อ',
    `เลขที่ใบสั่งซื้อ: ${header.poNumber ?? '—'}`,
    `วันที่สั่งซื้อ: ${formatThaiDate(header.confirmedAt)}`,
    `ผู้สั่งซื้อ: ${header.signerName ?? header.createdByName}`,
    `Template: ${header.templateName ?? '—'}`,
  ]
  metadata.forEach((value, index) => {
    const row = index + 1
    sheet.mergeCells(row, 1, row, 7)
    const cell = sheet.getCell(row, 1)
    cell.value = value
    cell.font = { size: row === 3 ? 16 : 12, bold: row <= 3 }
    cell.alignment = { vertical: 'middle', wrapText: true }
    sheet.getRow(row).height = Math.max(row === 3 ? 28 : 21, 18 * Math.ceil(value.length / 100))
  })
  sheet.getRow(headerRow).values = [...PO_WORKBOOK_HEADERS]
  sheet.getRow(headerRow).height = 25
  printableLines(lines).forEach((line, index) => {
    const name = [line.itemCode, line.itemName].filter(Boolean).join(' · ')
    const text = [name, line.catalogNo && `Cat. No. ${line.catalogNo}`].filter(Boolean).join('\n')
    const row = sheet.addRow([index + 1, text, line.issued30d, line.stockBalance, line.minimumStock, line.orderQuantity, line.unit ?? ''])
    const textLines = text.split('\n').reduce((total, part) => total + Math.max(1, Math.ceil(part.length / 48)), 0)
    row.height = Math.min(409, Math.max(22, 16 * textLines + 6))
  })
  for (let row = headerRow; row <= sheet.rowCount; row++) {
    for (let col = 1; col <= 7; col++) {
      const cell = sheet.getCell(row, col)
      cell.font = { size: 12, bold: row === headerRow || col === 6 }
      cell.alignment = { vertical: 'middle', horizontal: col === 2 || col === 7 ? 'left' : 'right', wrapText: true }
      if (row > headerRow && col >= 3 && col <= 6) cell.numFmt = '#,##0.###'
      if (row === headerRow || col === 6) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: col === 6 ? 'FFFFF4CC' : 'FFEFF4F6' } }
      const edge = { style: 'thin' as const, color: { argb: 'FFCCDCE2' } }
      cell.border = { top: edge, bottom: edge, left: edge, right: edge }
    }
  }
  sheet.pageSetup.printArea = `A1:G${sheet.rowCount}`
  sheet.pageSetup.printTitlesRow = `${headerRow}:${headerRow}`
  const bytes = (await workbook.xlsx.writeBuffer()) as unknown as Uint8Array
  return Uint8Array.from(bytes).buffer
}
