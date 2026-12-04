'use client'

import { useMemo, useState } from 'react'
import { FileSpreadsheet, History, PackagePlus, XCircle } from 'lucide-react'
import { StockModuleShell } from '@/components/stock-module-shell'
import { DEFAULT_NEW_ITEM, NewItemFieldsEditor } from '@/components/stock/new-item-fields'
import { api, Button, Card, Field, Notice, PageHeader, Select, StatusBadge, type StatusTone } from '@/components/ui'
import { formatThaiDateTime } from '@/lib/bm/thai-date'
import { dispositionLabels, newItemProblem, type ImportDisposition, type NewItemFields } from '@/lib/stock/item-import'
import type { ItemImportRow, ItemImportWorkspace } from '@/lib/server/item-import'

type Edit = NewItemFields & { skip: boolean }
const tone: Record<ImportDisposition, StatusTone> = { New: 'accepted', Existing: 'neutral', Conflict: 'rejected', 'Duplicate in file': 'warning' }
const order: ImportDisposition[] = ['New', 'Conflict', 'Duplicate in file', 'Existing']

function initialEdits(rows: ItemImportRow[]): Record<string, Edit> {
  return Object.fromEntries(rows.filter((row) => row.disposition === 'New').map((row) => [row.id, { ...DEFAULT_NEW_ITEM, itemCode: row.rdthCode, name: row.description, skip: false }]))
}

/** Import new items from a supplier Bill: stage, review, apply (CHEM-IMMUNO incremental import). */
export function ItemImportView({ initialData }: { initialData: ItemImportWorkspace }) {
  const [data, setData] = useState(initialData)
  const [vendorId, setVendorId] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [inputKey, setInputKey] = useState(0)
  const [busy, setBusy] = useState<'' | 'stage' | 'apply' | 'cancel'>('')
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null)
  const [edits, setEdits] = useState<Record<string, Edit>>(() => initialEdits(initialData.preview?.rows ?? []))
  const [defaults, setDefaults] = useState<NewItemFields>({ ...DEFAULT_NEW_ITEM, itemCode: '', name: '' })
  const preview = data.preview
  const rows = useMemo(() => [...(preview?.rows ?? [])].sort((a, b) => order.indexOf(a.disposition) - order.indexOf(b.disposition) || a.lineNo - b.lineNo), [preview])
  const newRows = rows.filter((row) => row.disposition === 'New')
  const toCreate = newRows.filter((row) => !edits[row.id]?.skip)

  function load(next: ItemImportWorkspace) {
    setData(next)
    setEdits(initialEdits(next.preview?.rows ?? []))
  }

  async function stage() {
    if (!vendorId || !file) { setNotice({ tone: 'danger', text: 'เลือก Vendor และไฟล์ Bill (.xlsx) ก่อน' }); return }
    setBusy('stage'); setNotice(null)
    try {
      const form = new FormData()
      form.append('vendorId', vendorId)
      form.append('file', file)
      load(await api<ItemImportWorkspace>('/api/stock/item-import', { method: 'POST', body: form }))
      setFile(null); setInputKey((key) => key + 1)
      setNotice({ tone: 'success', text: 'อ่านไฟล์แล้ว · ตรวจทานรายการด้านล่างก่อนยืนยัน (ยังไม่มีการสร้างสินค้า)' })
    } catch (caught) { setNotice({ tone: 'danger', text: caught instanceof Error ? caught.message : 'อ่านไฟล์ไม่สำเร็จ' }) }
    finally { setBusy('') }
  }

  function applyDefaults() {
    setEdits((current) => Object.fromEntries(Object.entries(current).map(([id, edit]) => [id, { ...edit, categoryId: defaults.categoryId, unit: defaults.unit, minimumStock: defaults.minimumStock, expiryWarningDays: defaults.expiryWarningDays, trackLot: defaults.trackLot, trackExpiry: defaults.trackExpiry }])))
  }

  async function apply() {
    if (!preview) return
    for (const row of toCreate) {
      const problem = newItemProblem(edits[row.id])
      if (problem) { setNotice({ tone: 'danger', text: `แถว RDTH ${row.rdthCode}: ${problem}` }); return }
    }
    if (!window.confirm(`สร้างสินค้าใหม่ ${toCreate.length} รายการเข้าทะเบียน?`)) return
    setBusy('apply'); setNotice(null)
    try {
      const result = await api<{ created: number; workspace: ItemImportWorkspace }>(`/api/stock/item-import/${preview.id}/apply`, {
        method: 'POST', body: JSON.stringify({ edits: newRows.map((row) => ({ rowId: row.id, ...edits[row.id] })) }),
      })
      load(result.workspace)
      setNotice({ tone: 'success', text: `สร้างสินค้าใหม่ ${result.created} รายการแล้ว · Bill ครั้งต่อไปจะจับคู่ได้เอง` })
    } catch (caught) { setNotice({ tone: 'danger', text: `${caught instanceof Error ? caught.message : 'ยืนยันไม่สำเร็จ'} · ยังไม่มีสินค้าถูกสร้าง` }) }
    finally { setBusy('') }
  }

  async function cancel() {
    if (!preview || !window.confirm('ยกเลิกรอบนำเข้านี้? ทะเบียนสินค้าจะไม่เปลี่ยน')) return
    setBusy('cancel'); setNotice(null)
    try { load(await api<ItemImportWorkspace>(`/api/stock/item-import/${preview.id}/cancel`, { method: 'POST' })); setNotice({ tone: 'success', text: 'ยกเลิกรอบนำเข้าแล้ว' }) }
    catch (caught) { setNotice({ tone: 'danger', text: caught instanceof Error ? caught.message : 'ยกเลิกไม่สำเร็จ' }) }
    finally { setBusy('') }
  }

  return (
    <StockModuleShell>
      <PageHeader eyebrow="Item Master import" title="นำเข้าทะเบียนสินค้าจาก Bill" description="อ่านไฟล์ Bill ของผู้ขาย (รูปแบบเดียวกับการรับเข้า) แล้วสร้างสินค้าที่ยังไม่มีในทะเบียน · ไม่แก้สินค้าเดิม ไม่สร้าง Lot และไม่เพิ่มสต็อก" />
      {notice ? <Notice tone={notice.tone} onDismiss={() => setNotice(null)}>{notice.text}</Notice> : null}

      {!preview ? (
        <Card className="space-y-3 p-4">
          <p className="flex items-center gap-2 font-bold text-[#173d50]"><FileSpreadsheet className="size-5 text-[#0b7f76]" /> 1. เลือกไฟล์</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Vendor"><Select value={vendorId} onChange={(event) => setVendorId(event.target.value)} disabled={Boolean(busy)}><option value="">เลือก Vendor</option>{data.vendors.map((vendor) => <option key={vendor.id} value={vendor.id}>{vendor.code} · {vendor.name}</option>)}</Select></Field>
            <Field label="ไฟล์ Bill (.xlsx ไม่เกิน 2 MB)"><input key={inputKey} type="file" accept=".xlsx" disabled={Boolean(busy)} className="min-h-11 w-full text-sm file:mr-3 file:min-h-11 file:rounded-md file:border-0 file:bg-[#e4eff0] file:px-3 file:font-semibold file:text-[#173d50]" onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></Field>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" disabled={Boolean(busy) || !vendorId || !file} onClick={() => void stage()}>{busy === 'stage' ? 'กำลังอ่านไฟล์…' : 'อ่านไฟล์และตรวจทาน'}</Button>
            <a href="/api/receiving/import/supplier-bill/template" download className="text-xs font-semibold text-[#0b7f76] underline">ดาวน์โหลดไฟล์ตัวอย่าง (.xlsx)</a>
          </div>
        </Card>
      ) : (
        <>
          <Card className="space-y-3 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-bold text-[#173d50]">2. ตรวจทาน · {preview.fileName}</p>
                <p className="text-xs text-[#58747d]">Bill {preview.billNumber} · {preview.billDate} · Vendor {preview.vendorName} · อ่านโดย {preview.stagedByName} {formatThaiDateTime(preview.stagedAt)}</p>
              </div>
              <div className="flex flex-wrap gap-1">{order.map((key) => <StatusBadge key={key} tone={tone[key]} label={`${dispositionLabels[key]} ${rows.filter((row) => row.disposition === key).length}`} />)}</div>
            </div>
            {newRows.length ? (
              <div className="space-y-2 rounded-md border border-[#dce8e9] bg-[#f8fbfb] p-3">
                <p className="text-sm font-semibold text-[#173d50]">ค่าเริ่มต้นสำหรับสินค้าใหม่ทั้งชุด</p>
                <NewItemFieldsEditor value={defaults} onChange={setDefaults} categories={data.categories} withIdentity={false} disabled={Boolean(busy)} />
                <Button type="button" variant="secondary" disabled={Boolean(busy)} onClick={applyDefaults}>ใช้กับทุกแถวที่จะสร้าง</Button>
              </div>
            ) : <Notice>ไม่มีสินค้าใหม่ในไฟล์นี้ · ทุกแถวมีในทะเบียนแล้วหรือต้องจัดการเอง</Notice>}
          </Card>

          <ul className="space-y-2">
            {rows.map((row) => {
              const edit = edits[row.id]
              return (
                <li key={row.id} className="paper rounded-lg p-3 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#173d50]">{row.description}</p>
                      <p className="text-xs text-[#58747d]">Excel แถว {row.excelRows.join(', ')} · RDTH <span className="mono">{row.rdthCode}</span> · Material <span className="mono">{row.materialNo}</span></p>
                      {row.stockItemLabel ? <p className="text-xs text-[#58747d]">ในทะเบียน: {row.stockItemLabel}</p> : null}
                      {row.details ? <p className="text-xs font-semibold text-[#a83541]">{row.details}</p> : null}
                    </div>
                    <StatusBadge tone={tone[row.disposition]} label={dispositionLabels[row.disposition]} />
                  </div>
                  {row.disposition === 'New' && edit ? (
                    <div className="mt-3 space-y-2">
                      <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="size-4" checked={!edit.skip} disabled={Boolean(busy)} onChange={(event) => setEdits((current) => ({ ...current, [row.id]: { ...edit, skip: !event.target.checked } }))} /> สร้างรายการนี้</label>
                      {!edit.skip ? <NewItemFieldsEditor value={edit} onChange={(next) => setEdits((current) => ({ ...current, [row.id]: { ...next, skip: false } }))} categories={data.categories} disabled={Boolean(busy)} /> : null}
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>

          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={Boolean(busy) || !toCreate.length} onClick={() => void apply()}><PackagePlus className="size-4" />{busy === 'apply' ? 'กำลังสร้าง…' : `ยืนยันสร้าง ${toCreate.length} รายการ`}</Button>
            <Button type="button" variant="danger" disabled={Boolean(busy)} onClick={() => void cancel()}><XCircle className="size-4" />ยกเลิกรอบนี้</Button>
          </div>
          <p className="text-xs text-[#81979c]">ทั้งรอบสำเร็จหรือไม่สำเร็จพร้อมกัน · ถ้ามีรายการชนกับทะเบียนในตอนยืนยัน ระบบจะไม่สร้างอะไรเลย</p>
        </>
      )}

      <Card className="p-4">
        <p className="mb-2 flex items-center gap-2 font-bold text-[#173d50]"><History className="size-5 text-[#0b7f76]" /> ประวัติรอบนำเข้า</p>
        <ul className="divide-y divide-[#edf2f2] text-sm">
          {data.history.map((batch) => (
            <li key={batch.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>{batch.fileName} · Bill {batch.billNumber} · {batch.vendorName}<span className="block text-xs text-[#81979c]">{batch.stagedByName} · {formatThaiDateTime(batch.appliedAt ?? batch.cancelledAt ?? batch.stagedAt)}</span></span>
              <StatusBadge tone={batch.status === 'applied' ? 'accepted' : 'neutral'} label={batch.status === 'applied' ? `สร้าง ${batch.createdCount} รายการ` : 'ยกเลิก'} />
            </li>
          ))}
          {!data.history.length ? <li className="py-2 text-[#81979c]">ยังไม่มีประวัติ</li> : null}
        </ul>
      </Card>
    </StockModuleShell>
  )
}

