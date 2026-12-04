'use client'

import { useMemo, useState } from 'react'
import { Plus, Search } from 'lucide-react'
import { Input } from '@/components/ui'
import { searchItems, type PoItem } from '@/lib/purchase-orders/rules'

/** Filters the already-loaded item list on every keystroke (no request per key). */
export function PoItemSearch({ items, chosen, onAdd }: { items: PoItem[]; chosen: ReadonlySet<string>; onAdd: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const results = useMemo(() => searchItems(items, chosen, query), [items, chosen, query])
  return (
    <div className="grid gap-2">
      <label className="block">
        <span className="mb-1.5 block text-xs font-semibold text-[#4f6b75]">ค้นหาสินค้าเพื่อเพิ่ม</span>
        <span className="relative block">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#8ba0a5]" aria-hidden="true" />
          <Input className="pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="รหัส ชื่อ หรือ Cat. No." autoComplete="off" />
        </span>
      </label>
      {query.trim() ? <p role="status" className="text-xs text-[#6a838c]">พบ {results.length} รายการที่ยังไม่ได้เพิ่ม</p> : null}
      {query.trim() ? (
        <ul className="grid max-h-72 gap-1 overflow-y-auto rounded-lg border border-[#d6e2e3] bg-white p-1" aria-label="ผลการค้นหา">
          {results.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => onAdd(item.id)} className="flex min-h-12 w-full items-center gap-3 rounded-md px-3 py-2 text-left hover:bg-[#f1f7f7]">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm"><span className="mono text-[#6a838c]">{item.itemCode}</span> · {item.name}</span>
                  <span className="block text-xs text-[#8ba0a5]">{item.catalogNo ? `Cat. No. ${item.catalogNo} · ` : ''}หน่วย {item.unit}</span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-[#0b7f76]"><Plus className="size-4" aria-hidden="true" /> เพิ่ม</span>
              </button>
            </li>
          ))}
          {!results.length ? <li className="p-3 text-sm text-[#81979c]">ไม่พบสินค้าที่ยังไม่ได้เพิ่ม</li> : null}
        </ul>
      ) : null}
    </div>
  )
}
