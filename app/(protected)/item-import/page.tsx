import type { Metadata } from 'next'
import { ItemImportView } from '@/components/stock/item-import-view'
import { requireFullPageActor } from '@/lib/server/auth'
import { getItemImportWorkspace } from '@/lib/server/item-import'

export const metadata: Metadata = { title: 'นำเข้าทะเบียนสินค้า' }

// Admin and Staff (owner decision 2026-12-04). Assistant, Signer and SalesRep are redirected by requireFullPageActor.
export default async function ItemImportPage() {
  const actor = await requireFullPageActor()
  return <ItemImportView initialData={await getItemImportWorkspace(actor)} />
}
