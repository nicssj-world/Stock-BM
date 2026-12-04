import { notFound } from 'next/navigation'
import { ReceivingView } from '@/components/receiving-view'
import type { DeliverySource } from '@/lib/purchase-orders/delivery'
import { requireFullPageActor } from '@/lib/server/auth'
import { HttpError } from '@/lib/server/errors'
import { listDeliveryQueue } from '@/lib/server/po-delivery'
import { assertReceivingEnabled, getReceivingWorkspace } from '@/lib/server/receiving'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function ReceivingPage({ searchParams }: { searchParams: Promise<{ po?: string; delivery?: string }> }) {
  const actor = await requireFullPageActor()
  try {
    await assertReceivingEnabled()
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) notFound()
    throw error
  }
  const params = await searchParams
  const [workspace, deliveryQueue] = await Promise.all([getReceivingWorkspace(actor), listDeliveryQueue(actor)])
  // ?po=&delivery= comes from "นำไปรับเข้า" on a purchase order or the queue; only a pending .xlsx file is used.
  let initialDelivery: DeliverySource | null = null
  let deliveryError: string | null = null
  if (params.po || params.delivery) {
    const file = UUID.test(params.po ?? '') && UUID.test(params.delivery ?? '')
      ? deliveryQueue.find((item) => item.purchaseOrderId === params.po && item.attachmentId === params.delivery) ?? null
      : null
    if (!file) deliveryError = 'ไม่พบใบส่งของที่เลือก หรือไม่มีสิทธิ์รับเข้า'
    else if (file.status === 'draft') deliveryError = `ใบส่งของนี้กำลังรับเข้าโดย ${file.receiptOwnerName ?? 'เจ้าหน้าที่คนอื่น'} · ดำเนินการร่างใบรับเข้าเดิมให้เสร็จก่อน`
    else if (file.status !== 'pending') deliveryError = 'ใบส่งของนี้รับเข้าแล้ว · ห้ามรับซ้ำ'
    else if (!/\.xlsx$/i.test(file.fileName)) deliveryError = 'กรุณาใช้ไฟล์ .xlsx สำหรับรับเข้า'
    else initialDelivery = { purchaseOrderId: file.purchaseOrderId, attachmentId: file.attachmentId, poNumber: file.poNumber, fileName: file.fileName }
  }
  return <ReceivingView initialData={workspace} isAdmin={actor.role === 'Admin'} deliveryQueue={deliveryQueue} initialDelivery={initialDelivery} deliveryError={deliveryError} />
}
