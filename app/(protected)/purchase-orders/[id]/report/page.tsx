import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PrintButton } from '@/components/print-button'
import { PoSheet } from '@/components/purchase-orders/po-sheet'
import { formatThaiDateTime } from '@/lib/bm/thai-date'
import { requirePurchaseOrderPageActor } from '@/lib/server/auth'
import { getPurchaseOrder } from '@/lib/server/purchase-orders'

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return { title: `Purchase-Order-${(await params).id}` }
}

// Print-styled HTML (AGENTS.md): Thai text prints through the browser, not lib/reports/pdf.ts.
export default async function PurchaseOrderReportPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePurchaseOrderPageActor()
  const order = await getPurchaseOrder(actor, (await params).id)
  if (!order || order.header.status === 'draft') notFound()
  return (
    <main className="grid gap-4">
      <div className="flex items-center justify-between gap-3 print:hidden">
        <Link href={`/purchase-orders/${order.header.id}`} className="text-sm font-semibold text-[#0b7f76] underline">กลับใบสั่งซื้อ</Link>
        <PrintButton />
      </div>
      <PoSheet header={order.header} lines={order.lines} printOnly />
      <p className="text-xs text-[#789097]">พิมพ์เมื่อ {formatThaiDateTime(new Date())} · โดย {actor.displayName} · ใบสั่งซื้อไม่เปลี่ยนยอดคงคลัง</p>
      <style>{'@page{size:A4 landscape;margin:12mm}#print-report{border:1px solid #b8c8cc;border-radius:7px;background:#fff;color:#173d50;padding:8px 12px;font-size:13px;font-weight:700}@media print{body{background:#fff}}'}</style>
    </main>
  )
}
