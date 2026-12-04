'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronDown, ChevronUp, FilePlus2, Trash2, X } from 'lucide-react'
import { PoConfirmDialog } from '@/components/purchase-orders/po-confirm-dialog'
import { PoItemSearch } from '@/components/purchase-orders/po-item-search'
import { api, Button, Card, Field, Input, Notice } from '@/components/ui'
import type { PoItem } from '@/lib/purchase-orders/rules'

/** A template is only a named, ordered list of items; numbers are always read fresh when it is used. */
export function PoTemplateEditor({ templateId, initialName, initialItemIds, updatedAt, items, canManage }: {
  templateId: string | null
  initialName: string
  initialItemIds: string[]
  updatedAt: string | null
  items: PoItem[]
  canManage: boolean
}) {
  const router = useRouter()
  const itemMap = useMemo(() => new Map(items.map((item) => [item.id, item])), [items])
  const [name, setName] = useState(initialName)
  const [ids, setIds] = useState(initialItemIds)
  const [pending, setPending] = useState<'' | 'save' | 'delete'>('')
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const chosen = useMemo(() => new Set(ids), [ids])
  const editable = canManage || templateId === null
  const move = (index: number, delta: -1 | 1) => { const next = [...ids]; const [id] = next.splice(index, 1); next.splice(index + delta, 0, id); setIds(next) }

  async function save() {
    if (pending) return
    setPending('save'); setMessage(null)
    try {
      const result = await api<{ id: string }>('/api/purchase-orders/templates', { method: 'POST', body: JSON.stringify({ id: templateId, name, itemIds: ids, expectedUpdatedAt: updatedAt }) })
      router.replace(`/purchase-orders/templates/${result.id}?saved=${Date.now()}`)
      router.refresh()
    } catch (caught) { setMessage({ tone: 'danger', text: caught instanceof Error ? caught.message : 'เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่' }) }
    finally { setPending('') }
  }

  async function remove() {
    if (!templateId || pending) return
    setPending('delete'); setDeleteError('')
    try {
      await api(`/api/purchase-orders/templates/${templateId}`, { method: 'DELETE' })
      router.replace('/purchase-orders/templates?deleted=1'); router.refresh()
    } catch (caught) { setDeleteError(caught instanceof Error ? caught.message : 'เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่') }
    finally { setPending('') }
  }

  return (
    <Card className="grid gap-4 p-4 sm:p-5">
      <Field label="ชื่อ Template"><Input value={name} maxLength={120} disabled={!editable} onChange={(event) => setName(event.target.value)} placeholder="เช่น รายการสั่งซื้อประจำเดือน" /></Field>
      {editable ? <PoItemSearch items={items} chosen={chosen} onAdd={(id) => setIds((old) => old.includes(id) ? old : [...old, id])} /> : null}
      <div className="grid gap-1">
        <p className="text-sm font-semibold text-[#244854]">รายการสินค้า ({ids.length})</p>
        <ul className="grid divide-y divide-[#edf3f3] rounded-lg border border-[#d6e2e3]">
          {ids.map((id, index) => {
            const item = itemMap.get(id)
            return (
              <li key={id} className="flex min-h-12 items-center gap-2 px-3 py-2">
                <span className="w-6 shrink-0 text-right text-sm text-[#8ba0a5] tabular-nums">{index + 1}</span>
                <span className="min-w-0 flex-1 text-sm"><span className="mono text-[#6a838c]">{item?.itemCode ?? '—'}</span> · {item?.name ?? 'ไม่พบสินค้า'}
                  <span className="block text-xs text-[#8ba0a5]">{item?.catalogNo ? `Cat. No. ${item.catalogNo} · ` : ''}หน่วย {item?.unit ?? '—'}{item && !item.isActive ? ' · ปิดใช้งานแล้ว' : ''}</span></span>
                {editable ? <span className="flex shrink-0">
                  <Button type="button" variant="ghost" disabled={index === 0} aria-label="เลื่อนขึ้น" onClick={() => move(index, -1)}><ChevronUp className="size-4" aria-hidden="true" /></Button>
                  <Button type="button" variant="ghost" disabled={index === ids.length - 1} aria-label="เลื่อนลง" onClick={() => move(index, 1)}><ChevronDown className="size-4" aria-hidden="true" /></Button>
                  <Button type="button" variant="danger" aria-label={`นำ ${item?.itemCode ?? ''} ออก`} onClick={() => setIds((old) => old.filter((other) => other !== id))}><X className="size-4" aria-hidden="true" /></Button>
                </span> : null}
              </li>
            )
          })}
          {!ids.length ? <li className="p-4 text-center text-sm text-[#81979c]">ยังไม่มีสินค้า · ค้นหาแล้วกด “เพิ่ม”</li> : null}
        </ul>
      </div>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      {!editable ? <Notice>ผู้สร้างหรือ Admin เป็นผู้แก้ไข Template นี้ · ใช้ Template นี้สร้างใบสั่งซื้อได้</Notice> : null}
      <div className="flex flex-wrap justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {editable ? <Button type="button" className="min-h-12" disabled={Boolean(pending) || !name.trim()} aria-busy={pending === 'save'} onClick={() => void save()}>{pending === 'save' ? 'กำลังบันทึก…' : 'บันทึก Template'}</Button> : null}
          {templateId ? <Link href={`/purchase-orders?template=${templateId}`} className="inline-flex min-h-12 items-center gap-2 rounded-md border border-[#c9dadd] bg-white px-3.5 text-sm font-semibold text-[#244854]"><FilePlus2 className="size-4" aria-hidden="true" /> ใช้สร้างใบสั่งซื้อ</Link> : null}
        </div>
        {templateId && canManage ? <Button type="button" variant="danger" className="min-h-12" onClick={() => { setDeleteError(''); setDeleteOpen(true) }}><Trash2 className="size-4" aria-hidden="true" /> ลบ Template</Button> : null}
      </div>
      <PoConfirmDialog open={deleteOpen} danger title={`ลบ Template “${initialName}”?`} confirmLabel="ลบ Template" pendingLabel="กำลังลบ…" pending={pending === 'delete'} error={deleteError}
        onClose={() => setDeleteOpen(false)} onConfirm={() => void remove()}>
        <p className="text-[#6a838c]">ใบสั่งซื้อที่สร้างไปแล้วยังเก็บชื่อ Template เดิมไว้</p>
      </PoConfirmDialog>
    </Card>
  )
}
