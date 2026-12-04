import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { PoEditor } from '@/components/purchase-orders/po-editor'
import { Card, Notice, StatusBadge } from '@/components/ui'
import { formatThaiDateTime } from '@/lib/bm/thai-date'
import { requirePurchaseOrderPageActor } from '@/lib/server/auth'
import { getPoEditorData, isPoStaff, listMyDrafts } from '@/lib/server/purchase-orders'

export const metadata: Metadata = { title: 'สร้างใบสั่งซื้อ' }

export default async function PurchaseOrderCreatePage({ searchParams }: { searchParams: Promise<{ template?: string; deleted?: string }> }) {
  const actor = await requirePurchaseOrderPageActor()
  if (!isPoStaff(actor)) redirect('/purchase-orders/history')
  const params = await searchParams
  const [data, drafts] = await Promise.all([getPoEditorData(), listMyDrafts(actor)])
  const template = data.templates.find((item) => item.id === params.template) ?? null
  return (
    <main className="grid gap-5">
      {params.deleted ? <Notice tone="success">ลบฉบับร่างแล้ว</Notice> : null}
      <PoEditor key={template?.id ?? 'blank'} orderId={null} data={data} initialTemplateId={template?.id ?? null}
        initialLines={(template?.itemIds ?? []).map((itemId) => ({ itemId, quantity: '' }))} currentUserId={actor.id} isAdmin={actor.role === 'Admin'} />
      {drafts.length ? (
        <Card className="grid gap-2 p-4 sm:p-5">
          <h2 className="font-bold text-[#173d50]">ฉบับร่างของฉัน</h2>
          <ul className="grid gap-2">
            {drafts.map((draft) => (
              <li key={draft.id}>
                <Link href={`/purchase-orders/${draft.id}`} className="flex min-h-12 justify-between gap-3 rounded-lg border border-[#d6e2e3] p-3 hover:bg-[#f7fbfb]">
                  <span>{draft.templateName ?? 'ไม่ใช้ Template'}<span className="block text-sm text-[#6a838c]">แก้ไขล่าสุด {formatThaiDateTime(draft.updatedAt)}</span></span>
                  <StatusBadge tone="neutral" label="ฉบับร่าง" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </main>
  )
}
