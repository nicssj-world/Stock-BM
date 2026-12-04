'use client'

import { useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronDown, ChevronUp, Minus, Plus, RotateCcw, Save, Send, Trash2, X } from 'lucide-react'
import { PoConfirmDialog } from '@/components/purchase-orders/po-confirm-dialog'
import { PoItemSearch } from '@/components/purchase-orders/po-item-search'
import { api, Button, Card, Field, Input, Notice, Select } from '@/components/ui'
import { formatQuantity } from '@/lib/bm/rules'
import { formatThaiDateTime } from '@/lib/bm/thai-date'
import { addItems, belowMinimum, orderedLineCount, refreshLines, stepOrderQuantity, validateLines, type PoLine } from '@/lib/purchase-orders/rules'
import type { PoEditorData } from '@/lib/purchase-orders/types'

type SaveResult = { order: { id: string; status: string; poNumber: string | null } }

export function PoEditor({ orderId, data, initialTemplateId, initialLines, currentUserId, isAdmin, revision }: {
  orderId: string | null
  data: PoEditorData
  initialTemplateId: string | null
  initialLines: { itemId: string; quantity: string }[]
  currentUserId: string
  isAdmin: boolean
  /** Set when revising a confirmed order before the seller acknowledges it. */
  revision?: number
}) {
  const router = useRouter()
  const revising = revision !== undefined
  const metricMap = useMemo(() => new Map(Object.entries(data.metrics)), [data.metrics])
  const itemMap = useMemo(() => new Map(data.items.map((item) => [item.id, item])), [data.items])
  const clientKey = useRef(crypto.randomUUID())
  const [id, setId] = useState(orderId)
  const [templateId, setTemplateId] = useState(initialTemplateId)
  // Saved quantities are the user's own: they are never replaced by a later minimum.
  const [lines, setLines] = useState<PoLine[]>(() => initialLines.length && orderId
    ? initialLines.map((line) => ({ itemId: line.itemId, quantity: line.quantity, edited: true }))
    : refreshLines(initialLines.map((line) => ({ itemId: line.itemId, quantity: line.quantity, edited: false })), metricMap))
  const [dirty, setDirty] = useState(false)
  const [pending, setPending] = useState<'' | 'draft' | 'confirm' | 'template' | 'delete'>('')
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [templateOpen, setTemplateOpen] = useState(false)
  const [templateName, setTemplateName] = useState('')
  const [templateMode, setTemplateMode] = useState<'new' | 'update'>('new')
  const [switchTo, setSwitchTo] = useState<string | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [dialogError, setDialogError] = useState('')

  const chosen = useMemo(() => new Set(lines.map((line) => line.itemId)), [lines])
  const problems = useMemo(() => validateLines(lines), [lines])
  const ordered = orderedLineCount(lines)
  const selectedTemplate = data.templates.find((template) => template.id === templateId) ?? null
  const ownsTemplate = Boolean(selectedTemplate && (selectedTemplate.createdBy === currentUserId || isAdmin))

  const change = (next: PoLine[]) => { setLines(next); setDirty(true); setMessage(null) }
  const setQuantity = (itemId: string, quantity: string) => change(lines.map((line) => line.itemId === itemId ? { ...line, quantity, edited: true } : line))
  const move = (index: number, delta: -1 | 1) => { const next = [...lines]; const [line] = next.splice(index, 1); next.splice(index + delta, 0, line); change(next) }

  function applyTemplate(nextId: string | null, mode: 'replace' | 'merge') {
    const template = data.templates.find((item) => item.id === nextId)
    setTemplateId(nextId)
    if (!template) { setDirty(true); return }
    const ids = template.itemIds.filter((itemId) => itemMap.has(itemId))
    change(mode === 'replace' ? addItems([], ids, metricMap) : addItems(lines, ids, metricMap))
  }

  async function save(confirm: boolean) {
    if (pending) return
    if (problems.size) { setMessage({ tone: 'danger', text: 'ยอดสั่งซื้อบางรายการยังไม่ถูกต้อง · ตรวจรายการที่มีกรอบสีแดง' }); setConfirmOpen(false); return }
    setPending(confirm ? 'confirm' : 'draft'); setDialogError('')
    try {
      const result = await api<SaveResult>('/api/purchase-orders', {
        method: 'POST',
        body: JSON.stringify({
          id, clientKey: clientKey.current, templateId, confirm, useSavedSignature: confirm,
          ...(revising ? { expectedRevision: revision } : {}),
          lines: lines.map((line) => ({ itemId: line.itemId, quantity: Number(line.quantity.trim().replace(/,/g, '')) })),
        }),
      })
      setDirty(false)
      if (confirm) { router.push(`/purchase-orders/${result.order.id}?${revising ? 'revised' : 'created'}=1`); router.refresh(); return }
      setMessage({ tone: 'success', text: 'บันทึกฉบับร่างแล้ว · กลับมาแก้ไขต่อได้' })
      if (!id) { setId(result.order.id); router.replace(`/purchase-orders/${result.order.id}`) }
    } catch (caught) {
      const text = caught instanceof Error && caught.message !== 'Request failed' ? caught.message : 'เชื่อมต่อไม่สำเร็จ · กดอีกครั้งได้ ระบบจะไม่สร้างใบสั่งซื้อซ้ำ'
      if (confirm) setDialogError(text); else setMessage({ tone: 'danger', text })
    } finally { setPending('') }
  }

  async function saveTemplate() {
    if (pending) return
    setPending('template'); setDialogError('')
    try {
      const update = templateMode === 'update' && selectedTemplate
      const result = await api<{ id: string }>('/api/purchase-orders/templates', {
        method: 'POST',
        body: JSON.stringify({ id: update ? selectedTemplate.id : null, name: update ? selectedTemplate.name : templateName, itemIds: lines.map((line) => line.itemId) }),
      })
      setTemplateOpen(false); setTemplateId(result.id)
      setMessage({ tone: 'success', text: update ? `แก้ไข Template “${selectedTemplate.name}” แล้ว` : `บันทึก Template “${templateName.trim()}” แล้ว` })
      router.refresh()
    } catch (caught) { setDialogError(caught instanceof Error ? caught.message : 'เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่') }
    finally { setPending('') }
  }

  async function removeDraft() {
    if (!id || pending) return
    setPending('delete'); setDialogError('')
    try {
      await api(`/api/purchase-orders/${id}`, { method: 'DELETE' })
      router.replace('/purchase-orders?deleted=1'); router.refresh()
    } catch (caught) { setDialogError(caught instanceof Error ? caught.message : 'เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่') }
    finally { setPending('') }
  }

  const stepper = (line: PoLine, code: string) => {
    const invalid = problems.get(line.itemId)
    return (
      <div className="flex items-center justify-center gap-1">
        <button type="button" className="grid size-11 place-items-center rounded-md border border-[#d9c37a] bg-white" aria-label={`ลดยอดสั่งซื้อ ${code}`} onClick={() => setQuantity(line.itemId, stepOrderQuantity(line.quantity, -1))}><Minus className="size-4" aria-hidden="true" /></button>
        <input className={`h-11 w-20 rounded-md border bg-white px-1 text-center text-base font-bold tabular-nums outline-none focus:ring-2 focus:ring-[#0b7f76] ${invalid ? 'border-[#c0394b]' : 'border-[#c9dadd]'}`} inputMode="numeric" pattern="[0-9]*" autoComplete="off"
          value={line.quantity} aria-label={`ยอดสั่งซื้อ ${code}`} aria-invalid={Boolean(invalid) || undefined}
          onChange={(event) => setQuantity(line.itemId, event.target.value)} onFocus={(event) => event.currentTarget.select()} />
        <button type="button" className="grid size-11 place-items-center rounded-md border border-[#d9c37a] bg-white" aria-label={`เพิ่มยอดสั่งซื้อ ${code}`} onClick={() => setQuantity(line.itemId, stepOrderQuantity(line.quantity, 1))}><Plus className="size-4" aria-hidden="true" /></button>
      </div>
    )
  }

  return (
    <div className="grid gap-4 pb-28 md:pb-6">
      <Card className="grid gap-4 p-4 sm:p-5">
        <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
          {revising ? <p className="text-sm text-[#6a838c]">แก้ไขรายการและยอดสั่งซื้อ โดยใช้เลขที่ใบสั่งซื้อเดิม</p> : (
            <Field label="Template">
              <Select value={templateId ?? ''} onChange={(event) => {
                const next = event.target.value || null
                if (next && lines.length) { setSwitchTo(next); return }
                applyTemplate(next, 'replace')
              }}>
                <option value="">ไม่ใช้ Template</option>
                {data.templates.map((template) => <option key={template.id} value={template.id}>{template.name} ({template.itemIds.length} รายการ)</option>)}
              </Select>
            </Field>
          )}
          <div className="flex items-center gap-2 text-sm text-[#6a838c]">
            <span>ยอดเบิก ยอดคงเหลือ และจำนวนขั้นต่ำ ล่าสุดเมื่อ {formatThaiDateTime(data.metricsAt)}</span>
            <Button type="button" variant="secondary" onClick={() => router.refresh()} aria-label="โหลดตัวเลขล่าสุด"><RotateCcw className="size-4" aria-hidden="true" /></Button>
          </div>
        </div>
        <PoItemSearch items={data.items} chosen={chosen} onAdd={(itemId) => change(addItems(lines, [itemId], metricMap))} />
      </Card>

      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e0e9ea] px-4 py-2 text-sm">
          <span>รายการ <strong className="tabular-nums">{lines.length}</strong> · มียอดสั่ง <strong className="tabular-nums">{ordered}</strong>{dirty ? <span className="text-[#99601b]"> · ยังไม่ได้บันทึก</span> : null}</span>
          {!revising ? <Button type="button" variant="secondary" disabled={!lines.length || Boolean(pending)} onClick={() => { setDialogError(''); setTemplateName(''); setTemplateMode(ownsTemplate ? 'update' : 'new'); setTemplateOpen(true) }}><Save className="size-4" aria-hidden="true" /> บันทึก Template</Button> : null}
        </div>
        {lines.length === 0 ? <p className="p-5 text-center text-sm text-[#81979c]">ยังไม่มีรายการ · เลือก Template หรือค้นหาสินค้าเพื่อเพิ่ม</p> : (
          <ul className="divide-y divide-[#edf3f3]">
            {lines.map((line, index) => {
              const item = itemMap.get(line.itemId)
              const metric = metricMap.get(line.itemId)
              const low = metric ? belowMinimum(metric.stockBalance, metric.minimumStock) : false
              const code = item?.itemCode ?? ''
              return (
                <li key={line.itemId} className="grid gap-3 p-4 md:grid-cols-[minmax(0,1fr)_repeat(3,7rem)_auto_auto] md:items-center">
                  <div className="min-w-0">
                    <p className="mono text-xs text-[#6a838c]">{item?.itemCode ?? '—'}</p>
                    <p className="font-semibold break-words text-[#173d50]">{item?.name ?? 'ไม่พบสินค้า'}</p>
                    <p className="text-xs text-[#8ba0a5]">{item?.catalogNo ? `Cat. No. ${item.catalogNo} · ` : ''}หน่วย {item?.unit ?? '—'}</p>
                    {item && !item.isActive ? <p className="text-xs text-[#a83541]">ปิดใช้งานแล้ว · นำออกก่อนยืนยัน</p> : null}
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center md:contents">
                    <div className="md:text-right"><p className="text-xs text-[#6a838c]">ยอดเบิก 30 วัน</p><p className="font-semibold tabular-nums">{metric ? formatQuantity(metric.issued30d) : '—'}</p></div>
                    <div className="md:text-right"><p className="text-xs text-[#6a838c]">คงเหลือ</p><p className={`font-semibold tabular-nums ${low ? 'text-[#a83541]' : ''}`}>{metric ? formatQuantity(metric.stockBalance) : '—'}</p></div>
                    <div className="md:text-right"><p className="text-xs text-[#6a838c]">ขั้นต่ำ</p><p className="font-semibold tabular-nums">{metric ? formatQuantity(metric.minimumStock) : '—'}</p></div>
                  </div>
                  <div className="grid gap-1 rounded-md bg-[#fffbea] p-2">
                    <p className="text-center text-xs font-semibold text-[#6b5a1a]">ยอดสั่งซื้อ</p>
                    {stepper(line, code)}
                    {problems.get(line.itemId) ? <p className="text-center text-xs text-[#a83541]">{problems.get(line.itemId)}</p> : null}
                  </div>
                  <div className="flex justify-end gap-1">
                    <Button type="button" variant="ghost" disabled={index === 0} aria-label="เลื่อนขึ้น" onClick={() => move(index, -1)}><ChevronUp className="size-4" aria-hidden="true" /></Button>
                    <Button type="button" variant="ghost" disabled={index === lines.length - 1} aria-label="เลื่อนลง" onClick={() => move(index, 1)}><ChevronDown className="size-4" aria-hidden="true" /></Button>
                    <Button type="button" variant="danger" aria-label={`นำ ${code} ออก`} onClick={() => change(lines.filter((other) => other.itemId !== line.itemId))}><X className="size-4" aria-hidden="true" /></Button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+5rem)] z-30 md:static">
        <div className="paper grid grid-cols-2 gap-2 rounded-lg p-2 sm:flex sm:justify-end sm:p-3">
          {revising
            ? <Link className="inline-flex min-h-12 items-center justify-center rounded-md border border-[#c9dadd] bg-white px-3.5 text-sm font-semibold text-[#244854]" href={`/purchase-orders/${id}`}>ยกเลิกการแก้ไข</Link>
            : <Button type="button" variant="secondary" className="min-h-12" disabled={Boolean(pending)} aria-busy={pending === 'draft'} onClick={() => void save(false)}>{pending === 'draft' ? 'กำลังบันทึก…' : 'บันทึกฉบับร่าง'}</Button>}
          <Button type="button" className="min-h-12" disabled={!ordered || Boolean(pending)} onClick={() => { setDialogError(''); if (problems.size) { void save(true); return } setConfirmOpen(true) }}><Send className="size-4" aria-hidden="true" /> {revising ? 'บันทึกการแก้ไข' : 'ยืนยันสั่งซื้อ'}</Button>
        </div>
      </div>
      {id && !revising ? <Button type="button" variant="danger" className="w-fit" onClick={() => { setDialogError(''); setDeleteOpen(true) }}><Trash2 className="size-4" aria-hidden="true" /> ลบฉบับร่างนี้</Button> : null}

      <PoConfirmDialog open={confirmOpen} title={revising ? 'บันทึกการแก้ไขใบสั่งซื้อ?' : 'ยืนยันสั่งซื้อ?'} confirmLabel={revising ? 'บันทึกการแก้ไข' : 'ยืนยันสั่งซื้อ'}
        pendingLabel={revising ? 'กำลังบันทึก…' : 'กำลังสร้างใบสั่งซื้อ…'} pending={pending === 'confirm'} error={dialogError}
        onClose={() => setConfirmOpen(false)} onConfirm={() => void save(true)}>
        <p>สั่งซื้อ <strong>{ordered}</strong> รายการ ตามยอดที่กรอกไว้ {revising ? 'ระบบจะใช้เลขที่ใบสั่งซื้อเดิมและบันทึกข้อมูลใหม่ ณ เวลานี้' : 'ระบบจะรันเลขที่ใบสั่งซื้อและบันทึกยอดเบิก 30 วัน ยอดคงเหลือ และจำนวนขั้นต่ำ ณ เวลานี้'}</p>
        {lines.length > ordered ? <Notice tone="warning">รายการที่ยอดสั่งซื้อเป็น 0 ({lines.length - ordered} รายการ) จะเก็บไว้ในใบสั่งซื้อ แต่ไม่แสดงในเอกสารที่พิมพ์</Notice> : null}
        <p>{revising ? 'การบันทึกเป็นการยืนยันรายการที่แก้ไขในชื่อของคุณ หากมีลายเซ็นในบัญชี ระบบจะใช้ลายเซ็นของคุณ ไม่ใช้ลายเซ็นของผู้สร้างเดิม' : 'หากคุณบันทึกลายเซ็นไว้ในบัญชี ระบบจะใช้ลายเซ็นนั้นประกอบใบสั่งซื้อฉบับนี้'}</p>
        <p className="text-[#6a838c]">ใบสั่งซื้อไม่เปลี่ยนยอดคงคลัง · ยอดเพิ่มเมื่อรับเข้าตามปกติ</p>
      </PoConfirmDialog>

      <PoConfirmDialog open={templateOpen} title="บันทึกรายการเป็น Template" confirmLabel="บันทึก Template" pending={pending === 'template'} error={dialogError}
        onClose={() => setTemplateOpen(false)} onConfirm={() => void saveTemplate()}>
        {ownsTemplate && selectedTemplate ? (
          <div className="grid gap-2">
            <label className="flex min-h-11 items-center gap-2"><input type="radio" className="size-4" checked={templateMode === 'update'} onChange={() => setTemplateMode('update')} /> แก้ไข Template “{selectedTemplate.name}” ให้ตรงกับรายการนี้</label>
            <label className="flex min-h-11 items-center gap-2"><input type="radio" className="size-4" checked={templateMode === 'new'} onChange={() => setTemplateMode('new')} /> บันทึกเป็น Template ใหม่</label>
          </div>
        ) : null}
        {templateMode === 'new' ? <Field label="ชื่อ Template"><Input value={templateName} maxLength={120} onChange={(event) => setTemplateName(event.target.value)} placeholder="เช่น รายการสั่งซื้อประจำเดือน" autoFocus /></Field> : null}
        <p className="text-[#6a838c]">Template เก็บเฉพาะรายชื่อสินค้าและลำดับ ({lines.length} รายการ) · ตัวเลขจะดึงใหม่ทุกครั้งที่ใช้</p>
      </PoConfirmDialog>

      <PoConfirmDialog open={switchTo !== null} title="เปลี่ยน Template?" confirmLabel="แทนที่รายการ" cancelLabel="เพิ่มเฉพาะรายการใหม่"
        onClose={() => { if (switchTo) applyTemplate(switchTo, 'merge'); setSwitchTo(null) }} onConfirm={() => { applyTemplate(switchTo, 'replace'); setSwitchTo(null) }}>
        <p>แทนที่รายการ: ใช้รายการจาก Template ใหม่ทั้งหมด (ยอดที่แก้ไว้จะหายไป)</p>
        <p>เพิ่มเฉพาะรายการใหม่: เก็บรายการและยอดเดิมไว้ แล้วเพิ่มสินค้าที่ยังไม่มี</p>
      </PoConfirmDialog>

      <PoConfirmDialog open={deleteOpen} danger title="ลบฉบับร่างนี้?" confirmLabel="ลบฉบับร่าง" pendingLabel="กำลังลบ…" pending={pending === 'delete'} error={dialogError}
        onClose={() => setDeleteOpen(false)} onConfirm={() => void removeDraft()}>
        <p className="text-[#6a838c]">ฉบับร่างยังไม่ได้สั่งซื้อและไม่มีผลกับยอดคงคลัง</p>
      </PoConfirmDialog>
    </div>
  )
}

