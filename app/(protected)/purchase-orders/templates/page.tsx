import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ChevronRight, Pencil } from 'lucide-react'
import { PoTemplateEditor } from '@/components/purchase-orders/po-template-editor'
import { Card, Notice } from '@/components/ui'
import { formatThaiDateTime } from '@/lib/bm/thai-date'
import { requirePurchaseOrderPageActor } from '@/lib/server/auth'
import { isPoStaff, listPoItems, listPoTemplates } from '@/lib/server/purchase-orders'

export const metadata: Metadata = { title: 'Template ใบสั่งซื้อ' }

export default async function PurchaseOrderTemplatesPage({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const actor = await requirePurchaseOrderPageActor()
  if (!isPoStaff(actor)) redirect('/purchase-orders/history')
  const params = await searchParams
  const [templates, items] = await Promise.all([listPoTemplates(), listPoItems()])
  return (
    <main className="grid gap-5">
      {params.deleted ? <Notice tone="success">ลบ Template แล้ว</Notice> : null}
      <Card className="grid gap-2 p-4 sm:p-5">
        <h2 className="text-lg font-bold text-[#173d50]">Template ทั้งหมด ({templates.length})</h2>
        <ul className="grid gap-2">
          {templates.map((template) => {
            const canManage = template.createdBy === actor.id || actor.role === 'Admin'
            return (
              <li key={template.id}>
                <Link href={`/purchase-orders/templates/${template.id}`} className="flex min-h-12 items-center gap-3 rounded-lg border border-[#d6e2e3] p-3 hover:bg-[#f7fbfb]">
                  <span className="min-w-0 flex-1"><span className="font-semibold">{template.name}</span><span className="block text-sm text-[#6a838c]">{template.itemIds.length} รายการ · แก้ไขล่าสุด {formatThaiDateTime(template.updatedAt)}</span></span>
                  {canManage
                    ? <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-[#0b7f76]"><Pencil className="size-4" aria-hidden="true" /> แก้ไข</span>
                    : <span className="inline-flex shrink-0 items-center gap-1 text-sm text-[#6a838c]">ดูรายละเอียด <ChevronRight className="size-4" aria-hidden="true" /></span>}
                </Link>
              </li>
            )
          })}
        </ul>
        {!templates.length ? <p className="text-sm text-[#81979c]">ยังไม่มี Template</p> : null}
      </Card>
      <h2 className="text-lg font-bold text-[#173d50]">สร้าง Template ใหม่</h2>
      <PoTemplateEditor templateId={null} initialName="" initialItemIds={[]} updatedAt={null} items={items} canManage />
    </main>
  )
}
