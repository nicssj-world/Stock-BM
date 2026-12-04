import type { Metadata } from 'next'
import { PoHistoryList } from '@/components/purchase-orders/po-history-list'
import { requirePurchaseOrderPageActor } from '@/lib/server/auth'
import { isPoStaff, listPurchaseOrderHistory } from '@/lib/server/purchase-orders'

export const metadata: Metadata = { title: 'ประวัติใบสั่งซื้อ' }

export default async function PurchaseOrderHistoryPage() {
  const actor = await requirePurchaseOrderPageActor()
  const rows = await listPurchaseOrderHistory(actor)
  return <main><PoHistoryList rows={rows} staff={isPoStaff(actor)} /></main>
}
