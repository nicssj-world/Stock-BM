'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { FileText, History, PackageCheck, Tags } from 'lucide-react'
import type { ReceivingWorkspace } from '@/lib/receiving/types'
import { Card, Notice, PageHeader, StatCard, StatusBadge, Tabs } from '@/components/ui'
import { InvoiceEditor } from '@/components/receiving/invoice-editor'
import { ReceiptDraft } from '@/components/receiving/receipt-draft'
import { SupplierCodesPanel } from '@/components/receiving/supplier-codes-panel'
import { PoDeliveryQueue } from '@/components/receiving/po-delivery-queue'
import type { DeliveryFile, DeliverySource } from '@/lib/purchase-orders/delivery'

type ReceivingTab = 'receive' | 'invoices' | 'history' | 'codes'

export function ReceivingView({ initialData, isAdmin = false, deliveryQueue = [], initialDelivery = null, deliveryError = null }: { initialData: ReceivingWorkspace; isAdmin?: boolean; deliveryQueue?: DeliveryFile[]; initialDelivery?: DeliverySource | null; deliveryError?: string | null }) {
  const router = useRouter()
  const [data, setData] = useState(initialData)
  const [delivery, setDelivery] = useState<DeliverySource | null>(initialDelivery)
  const [seenDelivery, setSeenDelivery] = useState(initialDelivery?.attachmentId ?? null)
  const [draftKey, setDraftKey] = useState(0)
  // A new delivery note chosen from the queue (?po=&delivery=) starts a fresh receive form.
  if ((initialDelivery?.attachmentId ?? null) !== seenDelivery) {
    setSeenDelivery(initialDelivery?.attachmentId ?? null)
    setDelivery(initialDelivery)
    if (initialDelivery) setDraftKey((key) => key + 1)
  }

  function clearDelivery() {
    // Drop ?po=&delivery= without remounting the form, so the assessment dialog stays open; then reload the queue.
    setDelivery(null)
    window.history.replaceState(null, '', '/receiving')
    router.refresh()
  }
  const [tab, setTab] = useState<ReceivingTab>('receive')
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null)

  function onSaved(next: ReceivingWorkspace, text: string) {
    setData(next)
    setNotice({ tone: 'success', text })
  }

  function onError(text: string) {
    setNotice({ tone: 'danger', text })
  }

  const pendingCodes = data.supplierCodes.filter((code) => code.status === 'pending').length
  const tabs = [
    { key: 'receive' as const, label: 'รับเข้า / Receive', icon: PackageCheck },
    { key: 'invoices' as const, label: 'ใบส่งของ / Invoices', icon: FileText },
    { key: 'history' as const, label: 'ประวัติ / History', icon: History },
    { key: 'codes' as const, label: `รหัสผู้ขาย${pendingCodes ? ` (${pendingCodes})` : ''}`, icon: Tags },
  ]

  return (
    <div className="mx-auto max-w-[1500px] space-y-5">
      <PageHeader eyebrow="Stock receiving" title="รับเข้าสินค้า / Receiving" description="ใบรับเข้าใหม่แยกจาก ledger เดิม และจะเขียน stock ผ่าน confirm path ที่ตรวจสอบซ้ำในฐานข้อมูล" />
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      {deliveryError ? <Notice tone="danger">{deliveryError}</Notice> : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="ร่างใบรับเข้า" value={data.receipts.filter((receipt) => receipt.status === 'draft').length} />
        <StatCard label="ยืนยันแล้ว" value={data.receipts.filter((receipt) => receipt.status === 'confirmed').length} tone="accepted" />
        <StatCard label="Vendor ใช้งาน" value={data.vendors.filter((vendor) => vendor.isActive).length} />
      </div>
      <Tabs tabs={tabs} active={tab} onChange={setTab} />
      {tab === 'receive' && deliveryQueue.length ? <PoDeliveryQueue items={deliveryQueue} /> : null}
      {tab === 'receive' ? <ReceiptDraft key={draftKey} data={data} onSaved={onSaved} onError={onError} delivery={delivery} onDeliveryDone={clearDelivery} /> : null}
      {tab === 'invoices' ? <InvoiceEditor data={data} onSaved={onSaved} onError={onError} canCloseShort={isAdmin} /> : null}
      {tab === 'history' ? <HistoryList data={data} /> : null}
      {tab === 'codes' ? <SupplierCodesPanel data={data} isAdmin={isAdmin} onSaved={onSaved} onError={onError} /> : null}
    </div>
  )
}

function HistoryList({ data }: { data: ReceivingWorkspace }) {
  const rows = data.receipts.filter((receipt) => receipt.status !== 'draft')
  return <Card className="overflow-hidden"><div className="divide-y divide-[#edf2f2]">{rows.map((receipt) => {
    const assessment = data.assessments.find((item) => item.receiptId === receipt.id)
    return <div key={receipt.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"><div><p className="font-semibold text-[#315763]">{receipt.receiptNo ?? receipt.id.slice(0, 8)}</p><p className="text-xs text-[#81979c]">{receipt.receivedDate} · {receipt.lines.length} lines · {receipt.stockTransactionId ? `ledger ${receipt.stockTransactionId.slice(0, 8)}` : 'ยังไม่มี ledger'}</p></div><div className="flex items-center gap-3">{assessment ? <StatusBadge tone={assessment.status === 'completed' ? 'accepted' : 'warning'} label={assessment.status === 'completed' ? 'ประเมินแล้ว' : 'รอประเมิน'} /> : null}<Link href={`/receiving/receipts/${receipt.id}/report`} className="text-xs font-semibold text-[#0b7f76] hover:underline">เปิดรายงาน</Link><StatusBadge tone={receipt.status === 'confirmed' ? 'accepted' : 'neutral'} label={receipt.status} /></div></div>
  })}{!rows.length ? <p className="p-8 text-center text-sm text-[#81979c]">ยังไม่มีประวัติ</p> : null}</div></Card>
}
