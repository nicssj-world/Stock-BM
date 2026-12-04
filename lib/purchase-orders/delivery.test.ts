import { describe, expect, it } from 'vitest'
import { deliveryMime, deliveryPoMismatch, deliveryReceiveHref, validDeliveryName, XLS_MIME, XLSX_MIME } from '@/lib/purchase-orders/delivery'

const xlsx = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3])
const xls = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0])

describe('delivery note files (CHEM-IMMUNO po-delivery-server rules)', () => {
  it('accepts Excel only, by extension and by magic bytes', () => {
    expect(deliveryMime('bill.xlsx', xlsx)).toBe(XLSX_MIME)
    expect(deliveryMime('BILL.XLS', xls)).toBe(XLS_MIME)
    expect(deliveryMime('bill.xlsx', xls)).toBeNull()
    expect(deliveryMime('bill.xls', xlsx)).toBeNull()
    expect(deliveryMime('bill.pdf', xlsx)).toBeNull()
    expect(deliveryMime('bill.xlsx', new Uint8Array())).toBeNull()
    expect(deliveryMime('bill.xlsx', new Uint8Array(4 * 1024 * 1024 + 1).fill(0x50))).toBeNull()
  })

  it('refuses unsafe or overlong file names', () => {
    expect(validDeliveryName('ใบส่งของ PO-2569-0001.xlsx')).toBe(true)
    expect(validDeliveryName('../bill.xlsx')).toBe(false)
    expect(validDeliveryName('a\b.xlsx')).toBe(false)
    expect(validDeliveryName('bill\u0000.xlsx')).toBe(false)
    expect(validDeliveryName(`${'ก'.repeat(60)}.xlsx`)).toBe(false)
  })

  it('fails closed when the Bill names another purchase order or is consignment', () => {
    const rows = [{ customerPo: 'PO-2569-0001' }]
    expect(deliveryPoMismatch({ poNumber: 'PO-2569-0001', rows }, 'PO-2569-0001')).toBe(false)
    expect(deliveryPoMismatch({ poNumber: 'po-2569-0001 ', rows }, 'PO-2569-0001')).toBe(false)
    expect(deliveryPoMismatch({ poNumber: '', rows: [{ customerPo: '' }] }, 'PO-2569-0001')).toBe(false)
    expect(deliveryPoMismatch({ poNumber: 'PO-2569-0002', rows }, 'PO-2569-0001')).toBe(true)
    expect(deliveryPoMismatch({ poNumber: '', rows: [{ customerPo: 'Consignment' }] }, 'PO-2569-0001')).toBe(true)
  })

  it('links to the receiving page with the order and file', () => {
    expect(deliveryReceiveHref('a', 'b')).toBe('/receiving?po=a&delivery=b')
  })
})
