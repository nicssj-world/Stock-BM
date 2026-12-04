'use client'

import { useState } from 'react'
import { FileSpreadsheet } from 'lucide-react'
import { Button, Notice } from '@/components/ui'
import type { DeliverySource } from '@/lib/purchase-orders/delivery'
import type { SupplierBillImport } from '@/lib/receiving/supplier-bill'

/** Uses the delivery note the sales representative attached to the purchase order, instead of uploading a Bill again. */
export function DeliveryBillImport({ delivery, disabled, vendorSelected, imported, onImport, onClear, onCancel }: {
  delivery: DeliverySource
  disabled: boolean
  vendorSelected: boolean
  imported: SupplierBillImport | null
  onImport: () => Promise<void>
  onClear: () => void
  onCancel: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run() {
    if (!vendorSelected) return setError('กรุณาเลือก Vendor ให้ตรงกับ Bill ก่อน')
    setBusy(true)
    setError(null)
    try {
      await onImport()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'อ่านใบส่งของไม่สำเร็จ กรุณาลองใหม่')
    } finally {
      setBusy(false)
    }
  }

  return <div className="space-y-2 rounded-md border border-[#bddedc] bg-[#f1faf9] p-3">
    <div className="flex items-start gap-3">
      <FileSpreadsheet className="mt-0.5 size-5 shrink-0 text-[#0b7f76]" aria-hidden />
      <div className="min-w-0">
        <p className="text-sm font-bold text-[#173d50]">รับเข้าจากใบส่งของในใบสั่งซื้อ {delivery.poNumber}</p>
        <p className="text-xs break-all text-[#58747d]">ไฟล์จากผู้แทนขาย: <b>{delivery.fileName}</b> · ไม่ต้องอัปโหลดซ้ำ · ระบบตรวจ Customer PO ในไฟล์ต้องตรงกับใบสั่งซื้อ และไม่เพิ่ม stock จนกว่าจะยืนยัน</p>
      </div>
    </div>
    {imported ? <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <p className="text-[#315763]">นำเข้า <b>Bill {imported.invoiceNumber}</b> · {imported.invoiceDate} · PO {imported.poNumber} · {imported.rowCount} แถว → {imported.lots.length} LOT</p>
      <Button type="button" variant="ghost" disabled={disabled} onClick={onClear}>ล้างรายการที่นำเข้า</Button>
    </div> : <div className="flex flex-wrap gap-2">
      <Button type="button" disabled={disabled || busy || !vendorSelected} onClick={() => void run()}>{busy ? 'กำลังอ่านใบส่งของ…' : 'นำเข้าใบส่งของ'}</Button>
      <Button type="button" variant="ghost" disabled={disabled || busy} onClick={onCancel}>ไม่ใช้ใบส่งของนี้</Button>
    </div>}
    {!vendorSelected && !imported ? <p className="text-xs text-[#81979c]">เลือก Vendor ด้านบนให้ตรงกับ Bill ก่อนนำเข้า</p> : null}
    {error ? <Notice tone="danger">{error}</Notice> : null}
  </div>
}
