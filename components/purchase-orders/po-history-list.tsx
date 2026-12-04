'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Search } from 'lucide-react'
import { Card, Input, StatusBadge, type StatusTone } from '@/components/ui'
import { formatThaiDate, formatThaiDateTime } from '@/lib/bm/thai-date'
import { normalize, poStatusLabels, type PoStatus } from '@/lib/purchase-orders/rules'
import type { PoHistoryRow } from '@/lib/purchase-orders/types'

type Filter = 'all' | PoStatus | 'awaiting_confirmation' | 'seller_confirmed'
const FILTERS: { key: Filter; label: string; staffOnly?: boolean }[] = [
  { key: 'all', label: 'ทั้งหมด' },
  { key: 'ordered', label: 'สั่งซื้อแล้ว' },
  { key: 'draft', label: 'ฉบับร่าง', staffOnly: true },
  { key: 'cancelled', label: 'ยกเลิก' },
  { key: 'awaiting_confirmation', label: 'รอยืนยัน' },
  { key: 'seller_confirmed', label: 'ยืนยันแล้ว' },
]
const statusTone: Record<PoStatus, StatusTone> = { draft: 'neutral', ordered: 'accepted', cancelled: 'rejected' }

function matches(row: PoHistoryRow, filter: Filter) {
  if (filter === 'all') return true
  if (filter === 'awaiting_confirmation') return row.status === 'ordered' && !row.acknowledgedAt
  if (filter === 'seller_confirmed') return Boolean(row.acknowledgedAt)
  return row.status === filter
}

function SellerStatus({ row }: { row: PoHistoryRow }) {
  if (row.acknowledgedAt) return <div className="grid gap-0.5"><StatusBadge tone="accepted" label="ยืนยันแล้ว" /><span className="text-sm">{row.acknowledgedByName}</span><span className="text-xs text-[#6a838c]">{formatThaiDateTime(row.acknowledgedAt)}</span></div>
  if (row.status === 'ordered') return <StatusBadge tone="warning" label="รอยืนยัน" />
  return <span className="text-[#8ba0a5]">—</span>
}

export function PoHistoryList({ rows, staff }: { rows: PoHistoryRow[]; staff: boolean }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>(staff ? 'all' : 'awaiting_confirmation')
  const visible = useMemo(() => {
    const needle = normalize(query)
    return rows.filter((row) => matches(row, filter) && (!needle || normalize(`${row.poNumber ?? ''} ${row.templateName ?? ''} ${row.createdByName}`).includes(needle)))
  }, [rows, query, filter])
  const filters = FILTERS.filter((item) => staff || !item.staffOnly)
  const dateText = (row: PoHistoryRow) => row.confirmedAt ? formatThaiDate(row.confirmedAt) : `ร่าง · ${formatThaiDateTime(row.updatedAt)}`

  return (
    <Card className="grid min-w-0 gap-3 p-4 sm:p-5">
      <div className="grid items-end gap-3 lg:grid-cols-[minmax(0,1fr)_auto]">
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-[#4f6b75]">ค้นหาใบสั่งซื้อ</span>
          <span className="relative block">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#8ba0a5]" aria-hidden="true" />
            <Input className="pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="เลขที่ Template หรือผู้สร้าง" />
          </span>
        </label>
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#eef4f4] p-1 sm:grid-cols-6" role="group" aria-label="กรองตามสถานะ">
          {filters.map((item) => (
            <button key={item.key} type="button" aria-pressed={filter === item.key} onClick={() => setFilter(item.key)}
              className={`min-h-11 rounded-md px-2 text-sm ${filter === item.key ? 'bg-white font-semibold shadow-sm' : 'text-[#58747d]'}`}>{item.label}</button>
          ))}
        </div>
      </div>
      <ul className="grid gap-2">
        {visible.map((row) => (
          <li key={row.id}>
            <Link href={`/purchase-orders/${row.id}`} className="grid gap-2 rounded-lg border border-[#d6e2e3] p-3 hover:bg-[#f7fbfb] md:grid-cols-[10rem_minmax(0,1fr)_auto_12rem] md:items-center">
              <span className="grid gap-1"><strong className="mono">{row.poNumber ?? 'ฉบับร่าง'}</strong><span className="text-xs text-[#6a838c]">{dateText(row)}</span></span>
              <span className="min-w-0 text-sm"><span className="block">{row.templateName ?? 'ไม่ใช้ Template'} · {row.itemCount} รายการ</span><span className="block text-[#6a838c] [overflow-wrap:anywhere]">ผู้สร้าง {row.createdByName}</span></span>
              <span><StatusBadge tone={statusTone[row.status]} label={poStatusLabels[row.status]} /></span>
              <SellerStatus row={row} />
            </Link>
          </li>
        ))}
      </ul>
      {!visible.length ? <p className="p-4 text-center text-sm text-[#81979c]">{rows.length ? 'ไม่พบใบสั่งซื้อที่ค้นหา' : 'ยังไม่มีใบสั่งซื้อ'}</p> : null}
    </Card>
  )
}
