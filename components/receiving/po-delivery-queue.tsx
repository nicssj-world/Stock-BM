'use client'

import { useState } from 'react'
import Link from 'next/link'
import { FileSpreadsheet } from 'lucide-react'
import { Card } from '@/components/ui'
import { DeliveryReceiveAction } from '@/components/purchase-orders/po-delivery-files'
import { formatThaiDateTime } from '@/lib/bm/thai-date'
import { deliveryStatusLabel, type DeliveryFile } from '@/lib/purchase-orders/delivery'

const groups = [['pending', 'รอรับเข้า'], ['draft', 'กำลังรับเข้า'], ['received', 'รับเข้าแล้ว']] as const

/** Delivery notes attached by sales representatives, waiting to be received (CHEM-IMMUNO PoDeliveryQueue). */
export function PoDeliveryQueue({ items }: { items: DeliveryFile[] }) {
  const [filter, setFilter] = useState<'pending' | 'draft' | 'received'>('pending')
  const visible = items.filter((item) => item.status === filter)
  return (
    <Card className="grid gap-3 p-4 sm:p-5">
      <h2 className="flex items-center gap-2 font-semibold text-[#173d50]"><FileSpreadsheet className="size-5" aria-hidden="true" /> ใบส่งของจากผู้แทนขาย</h2>
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="สถานะใบส่งของ">
        {groups.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}
            className={`min-h-11 rounded-md px-2 text-xs font-semibold sm:text-sm ${filter === key ? 'bg-[#0b7f76] text-white' : 'border border-[#c9dadd] bg-white text-[#244854]'}`}>
            {label} ({items.filter((item) => item.status === key).length})
          </button>
        ))}
      </div>
      <ul className="grid max-h-96 gap-2 overflow-y-auto">
        {visible.map((item) => (
          <li key={item.attachmentId} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#d6e2e3] p-3">
            <div className="min-w-0 flex-1 basis-48">
              <p className="font-medium break-all">{item.fileName}</p>
              <p className="text-sm"><Link className="underline" href={`/purchase-orders/${item.purchaseOrderId}`}>{item.poNumber}</Link> · {deliveryStatusLabel(item)}</p>
              <p className="text-xs text-[#6a838c]">{item.uploaderName ?? '—'} · {formatThaiDateTime(item.uploadedAt)}</p>
            </div>
            <DeliveryReceiveAction file={item} receivingEnabled />
          </li>
        ))}
        {!visible.length ? <li className="text-sm text-[#81979c]">ไม่มีรายการ</li> : null}
      </ul>
    </Card>
  )
}
