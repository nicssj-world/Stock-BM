import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PoDeliveryFiles, PoReceivingProgress } from '@/components/purchase-orders/po-delivery-files'
import { PoDocumentView } from '@/components/purchase-orders/po-document-view'
import { PoEditor } from '@/components/purchase-orders/po-editor'
import { formatThaiDateTime } from '@/lib/bm/thai-date'
import { requirePurchaseOrderPageActor } from '@/lib/server/auth'
import { canUploadDelivery, listDeliveryFiles, loadReceivedQuantities } from '@/lib/server/po-delivery'
import { getPoEditorData, getPurchaseOrder, isPoStaff, orderPermissions } from '@/lib/server/purchase-orders'
import { getReceivingNavEnabled } from '@/lib/server/receiving'

export const metadata: Metadata = { title: 'ใบสั่งซื้อ' }

export default async function PurchaseOrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string; edit?: string; revised?: string }> }) {
  const actor = await requirePurchaseOrderPageActor()
  const { id } = await params
  const query = await searchParams
  const order = await getPurchaseOrder(actor, id)
  if (!order) notFound()
  const { header, lines } = order
  const permissions = orderPermissions(actor, header)
  const editing = permissions.canEdit && query.edit === '1'

  if (header.status !== 'draft' && !editing) {
    // A confirmed order always shows its saved snapshot, never today's stock or minimum.
    // Delivery notes and receiving progress appear once the sales representative acknowledged it.
    const [files, received, receivingEnabled] = header.acknowledgedAt
      ? await Promise.all([listDeliveryFiles(actor, header.id), loadReceivedQuantities(actor, header.id), getReceivingNavEnabled()])
      : [null, null, false]
    return (
      <PoDocumentView key={`${header.id}:${header.orderRevision}`} header={header} lines={lines} created={Boolean(query.created)} revised={query.revised === '1'} {...permissions}>
        {files ? <PoDeliveryFiles orderId={header.id} files={files} canUpload={canUploadDelivery(actor, header)} staff={isPoStaff(actor)} receivingEnabled={receivingEnabled} /> : null}
        {received ? <PoReceivingProgress lines={lines} received={received} /> : null}
      </PoDocumentView>
    )
  }

  const data = await getPoEditorData(lines.map((line) => line.itemId))
  return (
    <main className="grid gap-4">
      {editing
        ? <h2 className="text-lg font-semibold text-[#173d50]">แก้ไขใบสั่งซื้อ {header.poNumber}</h2>
        : <p className="text-sm text-[#6a838c]">ฉบับร่าง · สร้างเมื่อ {formatThaiDateTime(header.createdAt)} · แก้ไขล่าสุด {formatThaiDateTime(header.updatedAt)}</p>}
      <PoEditor key={`${header.id}:${editing ? header.orderRevision : 'draft'}`} revision={editing ? header.orderRevision : undefined} orderId={header.id} data={data}
        initialTemplateId={header.templateId} initialLines={lines.map((line) => ({ itemId: line.itemId, quantity: String(line.orderQuantity) }))}
        currentUserId={actor.id} isAdmin={actor.role === 'Admin'} />
    </main>
  )
}
