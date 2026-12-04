import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { PoTemplateEditor } from '@/components/purchase-orders/po-template-editor'
import { Notice } from '@/components/ui'
import { requirePurchaseOrderPageActor } from '@/lib/server/auth'
import { isPoStaff, listPoItems, listPoTemplates } from '@/lib/server/purchase-orders'

export const metadata: Metadata = { title: 'Template ใบสั่งซื้อ' }

export default async function PurchaseOrderTemplatePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const actor = await requirePurchaseOrderPageActor()
  if (!isPoStaff(actor)) redirect('/purchase-orders/history')
  const { id } = await params
  const query = await searchParams
  const template = (await listPoTemplates()).find((item) => item.id === id)
  if (!template) notFound()
  const items = await listPoItems(template.itemIds)
  const canManage = template.createdBy === actor.id || actor.role === 'Admin'
  return (
    <main className="grid gap-4">
      <Link href="/purchase-orders/templates" className="inline-flex min-h-11 w-fit items-center text-sm font-semibold text-[#0b7f76]">← Template ทั้งหมด</Link>
      <h2 className="text-lg font-bold text-[#173d50]">{canManage ? 'แก้ไข Template' : 'รายละเอียด Template'}</h2>
      {query.saved ? <Notice tone="success">บันทึก Template แล้ว</Notice> : null}
      <PoTemplateEditor key={template.updatedAt} templateId={template.id} initialName={template.name} initialItemIds={template.itemIds} updatedAt={template.updatedAt} items={items} canManage={canManage} />
    </main>
  )
}
