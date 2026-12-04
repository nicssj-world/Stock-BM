'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CircleCheck, FileSpreadsheet, Pencil, Printer, XCircle } from 'lucide-react'
import { PoConfirmDialog } from '@/components/purchase-orders/po-confirm-dialog'
import { PoSheet } from '@/components/purchase-orders/po-sheet'
import { api, Button, Card, Notice, StatusBadge } from '@/components/ui'
import { formatThaiDateTime } from '@/lib/bm/thai-date'
import { printableLines, purchaseOrderFilename } from '@/lib/purchase-orders/rules'
import type { PoDocumentHeader, PoDocumentLine } from '@/lib/purchase-orders/types'

/** A confirmed or cancelled order: its saved snapshot plus the actions the current user may take. */
export function PoDocumentView({ header, lines, created, revised, canCancel, canSellerConfirm, canEdit, children }: {
  header: PoDocumentHeader
  lines: PoDocumentLine[]
  created: boolean
  revised: boolean
  canCancel: boolean
  canSellerConfirm: boolean
  canEdit: boolean
  /** Delivery notes and receiving progress (after the seller acknowledges). */
  children?: ReactNode
}) {
  const router = useRouter()
  const [cancelOpen, setCancelOpen] = useState(false)
  const [pending, setPending] = useState<'' | 'cancel' | 'confirm' | 'excel'>('')
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const zero = lines.length - printableLines(lines).length

  async function confirmAsSeller() {
    if (!canSellerConfirm || pending) return
    setPending('confirm'); setActionError('')
    try {
      await api(`/api/purchase-orders/${header.id}/seller-confirm`, { method: 'POST', body: JSON.stringify({ expectedRevision: header.orderRevision }) })
      router.refresh()
    } catch (caught) { setActionError(caught instanceof Error ? caught.message : 'ยืนยันใบสั่งซื้อไม่สำเร็จ กรุณาลองใหม่') }
    finally { setPending('') }
  }

  async function exportExcel() {
    if (pending || !header.poNumber) return
    setPending('excel'); setActionError('')
    try {
      const response = await fetch(`/api/purchase-orders/${header.id}/excel`)
      if (!response.ok || !response.headers.get('content-type')?.startsWith('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')) {
        setActionError('ดาวน์โหลดไฟล์ Excel ไม่สำเร็จ กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง'); return
      }
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = purchaseOrderFilename(header.poNumber)
      document.body.append(link)
      link.click()
      link.remove()
      // Safari can begin reading the blob after the click handler completes.
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
    } catch { setActionError('เชื่อมต่อไม่สำเร็จ กรุณาลองดาวน์โหลดไฟล์ Excel อีกครั้ง') }
    finally { setPending('') }
  }

  async function cancel() {
    if (pending) return
    setPending('cancel'); setError('')
    try {
      await api(`/api/purchase-orders/${header.id}/cancel`, { method: 'POST' })
      setCancelOpen(false); router.refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'ยกเลิกใบสั่งซื้อไม่สำเร็จ กรุณาลองใหม่') }
    finally { setPending('') }
  }

  return (
    <div className="grid min-w-0 gap-4">
      {revised ? <Notice tone="success">บันทึกการแก้ไขใบสั่งซื้อสำเร็จ</Notice> : null}
      {created ? <Notice tone="success">สร้างใบสั่งซื้อสำเร็จ · เลขที่ {header.poNumber}</Notice> : null}
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <Link href={`/purchase-orders/${header.id}/report`} className="inline-flex min-h-12 items-center gap-2 rounded-md bg-[#0b7f76] px-3.5 text-sm font-semibold text-white hover:bg-[#096b64]"><Printer className="size-4" aria-hidden="true" /> พิมพ์ / บันทึก PDF</Link>
        {header.poNumber ? <Button type="button" variant="secondary" className="min-h-12" disabled={Boolean(pending)} aria-busy={pending === 'excel'} onClick={() => void exportExcel()}><FileSpreadsheet className="size-4" aria-hidden="true" /> {pending === 'excel' ? 'กำลังเตรียมไฟล์…' : 'Export Excel'}</Button> : null}
        {canSellerConfirm ? <Button type="button" className="min-h-12" disabled={Boolean(pending)} aria-busy={pending === 'confirm'} aria-describedby="po-seller-signature-notice" onClick={() => void confirmAsSeller()}><CircleCheck className="size-4" aria-hidden="true" /> {pending === 'confirm' ? 'กำลังยืนยัน…' : 'ยืนยันใบสั่งซื้อ'}</Button> : null}
        {canEdit ? <Link className="inline-flex min-h-12 items-center gap-2 rounded-md border border-[#c9dadd] bg-white px-3.5 text-sm font-semibold text-[#244854]" href={`/purchase-orders/${header.id}?edit=1`}><Pencil className="size-4" aria-hidden="true" /> แก้ไขใบสั่งซื้อ</Link> : null}
        {canCancel ? <Button type="button" variant="danger" className="min-h-12" disabled={Boolean(pending)} onClick={() => { setError(''); setCancelOpen(true) }}><XCircle className="size-4" aria-hidden="true" /> ยกเลิกใบสั่งซื้อ</Button> : null}
        {canSellerConfirm ? <p id="po-seller-signature-notice" className="basis-full text-sm text-[#6a838c]">เมื่อยืนยัน ระบบจะใช้ลายเซ็นที่บันทึกไว้ในบัญชีของคุณ (ถ้ามี) · ตั้งค่าได้ที่ <Link href="/my-signature" className="underline">ลายเซ็นของฉัน</Link></p> : null}
        {zero > 0 ? <p className="basis-full text-sm text-[#6a838c]">รายการที่ยอดสั่งซื้อเป็น 0 ({zero} รายการ) แสดงบนหน้าจอเท่านั้น</p> : null}
      </div>
      {actionError ? <Notice tone="danger">{actionError}</Notice> : null}

      {header.status === 'ordered' || header.acknowledgedAt ? (
        <div aria-live="polite" className="print:hidden"><Card className="grid gap-1 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-[#173d50]">{header.acknowledgedAt ? 'ผู้แทนขายยืนยันแล้ว' : 'การยืนยันของผู้แทนขาย'}</h3>
            <StatusBadge tone={header.acknowledgedAt ? 'accepted' : 'warning'} label={header.acknowledgedAt ? 'ยืนยันแล้ว' : 'รอยืนยัน'} />
          </div>
          {header.acknowledgedAt ? <p className="text-sm">ผู้ยืนยัน: {header.acknowledgedByName}<span className="block text-[#6a838c]">{formatThaiDateTime(header.acknowledgedAt)}</span></p> : null}
        </Card></div>
      ) : null}
      {children}
      <PoSheet header={header} lines={lines} />

      <PoConfirmDialog open={cancelOpen} danger title={`ยกเลิกใบสั่งซื้อ ${header.poNumber}?`} confirmLabel="ยกเลิกใบสั่งซื้อ" cancelLabel="ไม่ยกเลิก" pendingLabel="กำลังยกเลิก…"
        pending={pending === 'cancel'} error={error} onClose={() => setCancelOpen(false)} onConfirm={() => void cancel()}>
        <p>เลขที่และข้อมูลเดิมยังเก็บไว้ในประวัติ · หากต้องแก้ไข ให้สร้างใบสั่งซื้อใหม่</p>
      </PoConfirmDialog>
    </div>
  )
}
