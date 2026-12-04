'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Download, FileSpreadsheet, Upload } from 'lucide-react'
import { api, Button, Card, Notice, StatusBadge, type StatusTone } from '@/components/ui'
import { formatQuantity } from '@/lib/bm/rules'
import { formatThaiDateTime } from '@/lib/bm/thai-date'
import { DELIVERY_LIMIT, deliveryReceiveHref, deliveryStatusLabel, type DeliveryFile } from '@/lib/purchase-orders/delivery'
import { receivingProgress, type ReceivedQuantity } from '@/lib/purchase-orders/rules'
import type { PoDocumentLine } from '@/lib/purchase-orders/types'

const tone: Record<DeliveryFile['status'], StatusTone> = { pending: 'warning', draft: 'investigate', received: 'accepted', cancelled: 'rejected' }

/** What a stock user can do next with one delivery file on the receiving side. */
export function DeliveryReceiveAction({ file, receivingEnabled }: { file: DeliveryFile; receivingEnabled: boolean }) {
  const link = 'inline-flex min-h-11 items-center rounded-md px-3 text-sm font-semibold'
  if (file.status === 'received' && file.receiptId) return <Link className={`${link} border border-[#c9dadd] bg-white text-[#244854]`} href={`/receiving/receipts/${file.receiptId}/report`}>ดูใบรับเข้า</Link>
  if (file.status === 'draft') return <span className="text-sm text-[#6a838c]">{file.ownDraft ? 'มีร่างใบรับเข้าของคุณที่หน้า รับเข้า' : `กำลังรับเข้าโดย ${file.receiptOwnerName ?? 'เจ้าหน้าที่คนอื่น'}`}</span>
  if (file.status !== 'pending' || !receivingEnabled) return null
  if (!/\.xlsx$/i.test(file.fileName)) return <span className="text-sm text-[#6a838c]">ต้องใช้ไฟล์ .xlsx สำหรับรับเข้า</span>
  return <Link className={`${link} bg-[#0b7f76] text-white hover:bg-[#096b64]`} href={deliveryReceiveHref(file.purchaseOrderId, file.attachmentId)}>นำไปรับเข้า</Link>
}

export function PoDeliveryFiles({ orderId, files, canUpload, staff, receivingEnabled }: { orderId: string; files: DeliveryFile[]; canUpload: boolean; staff: boolean; receivingEnabled: boolean }) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function upload() {
    if (!file || pending || !canUpload) return
    setError(''); setNotice('')
    if (!/\.(xlsx|xls)$/i.test(file.name) || file.size === 0 || file.size > DELIVERY_LIMIT) { setError('เลือกไฟล์ Excel (.xlsx หรือ .xls) ขนาดไม่เกิน 4 MB'); return }
    setPending(true)
    try {
      const form = new FormData()
      form.append('file', file)
      await api(`/api/purchase-orders/${orderId}/delivery`, { method: 'POST', body: form })
      setFile(null)
      if (input.current) input.current.value = ''
      setNotice('แนบใบส่งของสำเร็จ')
      router.refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'อัปโหลดไม่สำเร็จ กรุณาลองใหม่') }
    finally { setPending(false) }
  }

  return (
    <Card className="grid min-w-0 gap-3 p-4 print:hidden sm:p-5">
      <h3 className="flex items-center gap-2 font-semibold text-[#173d50]"><FileSpreadsheet className="size-5" aria-hidden="true" /> ใบส่งของ (Excel)</h3>
      {!files.length ? <p className="text-sm text-[#81979c]">ยังไม่มีไฟล์ใบส่งของ</p> : null}
      {!canUpload ? <p className="text-xs text-[#81979c]">แนบไฟล์ได้โดยผู้แทนที่ยืนยันใบสั่งซื้อ หรือ Admin (หลังยืนยันและก่อนยกเลิก)</p> : null}
      <ul className="grid gap-2">
        {files.map((item) => (
          <li key={item.attachmentId} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#d6e2e3] p-3">
            <div className="min-w-0 flex-1 basis-48">
              <p className="text-sm break-all">{item.fileName}</p>
              <p className="text-xs text-[#6a838c]">{item.uploaderName ? `ผู้แนบ: ${item.uploaderName} · ` : ''}{formatThaiDateTime(item.uploadedAt)}{item.sizeBytes !== null ? ` · ${Math.max(1, Math.round(item.sizeBytes / 1024))} KB` : ''}</p>
              <div className="mt-1"><StatusBadge tone={tone[item.status]} label={deliveryStatusLabel(item)} /></div>
            </div>
            <a className="inline-flex min-h-11 items-center gap-2 rounded-md border border-[#c9dadd] bg-white px-3 text-sm font-semibold text-[#244854]" href={`/api/purchase-orders/${orderId}/delivery/${item.attachmentId}`}><Download className="size-4" aria-hidden="true" /> ดาวน์โหลด</a>
            {staff ? <DeliveryReceiveAction file={item} receivingEnabled={receivingEnabled} /> : null}
          </li>
        ))}
      </ul>
      {canUpload ? (
        <div className="grid gap-2">
          <p className="text-xs text-[#6a838c]">ใช้ไฟล์ .xlsx รูปแบบ Bill สำหรับรับเข้าโดยตรง · ไฟล์ .xls ใช้ดาวน์โหลดได้เท่านั้น</p>
          <label className="block text-sm">
            <span className="mb-1.5 block text-xs font-semibold text-[#4f6b75]">แนบไฟล์ใบส่งของ (.xlsx หรือ .xls ไม่เกิน 4 MB ต่อไฟล์)</span>
            <input ref={input} type="file" accept=".xlsx,.xls" disabled={pending} className="min-h-11 w-full text-sm file:mr-3 file:min-h-11 file:rounded-md file:border-0 file:bg-[#e4eff0] file:px-3 file:font-semibold file:text-[#173d50]"
              onChange={(event) => { setFile(event.target.files?.[0] ?? null); setError(''); setNotice('') }} />
          </label>
          <Button type="button" className="w-fit" disabled={!file || pending} aria-busy={pending} onClick={() => void upload()}><Upload className="size-4" aria-hidden="true" /> {pending ? 'กำลังอัปโหลด…' : 'แนบใบส่งของ'}</Button>
        </div>
      ) : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {notice ? <Notice tone="success">{notice}</Notice> : null}
    </Card>
  )
}

export function PoReceivingProgress({ lines, received }: { lines: PoDocumentLine[]; received: ReceivedQuantity[] }) {
  const progress = receivingProgress(lines, received)
  const byItem = new Map(lines.map((line) => [line.itemId, line]))
  return (
    <section aria-label="ติดตามยอดรับเข้า" className="print:hidden"><Card className="grid gap-3 p-4">
      <div className="flex flex-wrap justify-between gap-2">
        <h3 className="font-semibold text-[#173d50]">ติดตามยอดรับเข้าจากใบส่งของ</h3>
        <StatusBadge tone={progress.label === 'รับครบ' ? 'accepted' : progress.label === 'รับเข้าบางส่วน' ? 'warning' : 'neutral'} label={progress.label} />
      </div>
      <p className="text-sm">รับครบ {progress.complete}/{progress.rows.length} รายการ · คำนวณจากใบรับเข้าที่ยืนยันแล้วซึ่งเชื่อมกับใบส่งของ ไม่นับใบรับที่ถูกกลับรายการ</p>
      <progress className="h-2 w-full" value={progress.complete} max={Math.max(1, progress.rows.length)} />
      <details>
        <summary className="cursor-pointer text-sm font-medium">ดูจำนวนรับและค้างรับรายสินค้า</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr><th className="p-2 text-left">สินค้า</th><th className="p-2 text-right">สั่ง</th><th className="p-2 text-right">รับแล้ว</th><th className="p-2 text-right">ค้างรับ</th><th className="p-2 text-left">หน่วย</th></tr></thead>
            <tbody>
              {progress.rows.map((row) => {
                const line = byItem.get(row.itemId)
                return (
                  <tr key={row.itemId} className="border-t border-[#edf3f3]">
                    <td className="p-2">{line?.itemCode} · {line?.itemName}{row.over ? <span className="block text-xs text-[#99601b]">รับเกินจำนวนสั่ง</span> : null}</td>
                    <td className="p-2 text-right tabular-nums">{formatQuantity(row.ordered)}</td>
                    <td className="p-2 text-right tabular-nums">{formatQuantity(row.received)}</td>
                    <td className="p-2 text-right tabular-nums">{formatQuantity(row.outstanding)}</td>
                    <td className="p-2">{line?.unit}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </details>
    </Card></section>
  )
}
