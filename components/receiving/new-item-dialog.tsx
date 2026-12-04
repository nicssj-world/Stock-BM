'use client'

import { useEffect, useState } from 'react'
import { PackagePlus, X } from 'lucide-react'
import { api, Button, Notice } from '@/components/ui'
import { DEFAULT_NEW_ITEM, NewItemFieldsEditor } from '@/components/stock/new-item-fields'
import type { SupplierBillLot } from '@/lib/receiving/supplier-bill'
import { newItemProblem, type NewItemFields } from '@/lib/stock/item-import'

/** Creates a new Item Master entry from an unmatched Bill LOT (CHEM-IMMUNO createSupplierExcelProduct). */
export function NewItemDialog({ lot, onCreate, onClose }: { lot: SupplierBillLot; onCreate: (fields: NewItemFields) => Promise<void>; onClose: () => void }) {
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([])
  const [fields, setFields] = useState<NewItemFields>({ ...DEFAULT_NEW_ITEM, itemCode: lot.rdthCode.trim(), name: lot.description.trim() })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<{ categories: { id: string; name: string }[] }>('/api/stock/item-import/categories')
      .then((result) => setCategories(result.categories))
      .catch(() => setError('โหลดหมวดสินค้าไม่สำเร็จ'))
  }, [])

  async function create() {
    const problem = newItemProblem(fields)
    if (problem) { setError(problem); return }
    setBusy(true); setError(null)
    try { await onCreate(fields) } catch (caught) { setError(caught instanceof Error ? caught.message : 'สร้างสินค้าไม่สำเร็จ') } finally { setBusy(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#0d2430]/60 sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose() }}>
      <div role="dialog" aria-modal="true" aria-labelledby="new-item-title" className="flex max-h-[96dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-[#e1eaeb] px-4 py-3">
          <div><p className="text-[11px] font-bold tracking-[.14em] text-[#0b7f76] uppercase">Item Master</p><h3 id="new-item-title" className="text-lg font-bold text-[#173d50]">สร้างสินค้าใหม่จากแถว Bill</h3>
            <p className="text-xs text-[#58747d]">RDTH <span className="mono">{lot.rdthCode}</span> · Material <span className="mono">{lot.materialNo}</span> · {lot.description}</p></div>
          <button type="button" aria-label="ปิด" disabled={busy} className="grid size-11 shrink-0 place-items-center rounded-md text-[#58747d] hover:bg-[#eef5f4]" onClick={onClose}><X className="size-5" /></button>
        </div>
        <div className="space-y-3 overflow-y-auto px-4 py-4">
          <NewItemFieldsEditor value={fields} onChange={setFields} categories={categories} disabled={busy} />
          <p className="text-xs text-[#58747d]">Cat. No. = RDTH Code · ระบบจำ RDTH และ Material ของ Vendor นี้ให้อัตโนมัติ · ถ้ามีสินค้าชื่อหรือรหัสเดียวกันอยู่แล้ว ระบบจะไม่สร้างซ้ำ ให้ใช้ “จับคู่และจำไว้” กับสินค้าเดิมแทน</p>
          {error ? <Notice tone="danger">{error}</Notice> : null}
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-[#e1eaeb] bg-[#fbfdfd] px-4 py-3">
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>ยกเลิก</Button>
          <Button type="button" disabled={busy} onClick={() => void create()}><PackagePlus className="size-4" />{busy ? 'กำลังสร้าง…' : 'สร้างสินค้าและจับคู่'}</Button>
        </div>
      </div>
    </div>
  )
}
