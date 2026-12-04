import { PoSubnav } from '@/components/purchase-orders/po-subnav'
import { requirePurchaseOrderPageActor } from '@/lib/server/auth'
import { isPoStaff } from '@/lib/server/purchase-orders'

export default async function PurchaseOrdersLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePurchaseOrderPageActor()
  return (
    <div className="mx-auto grid max-w-6xl min-w-0 gap-5 print:max-w-none">
      <div className="grid gap-3 print:hidden">
        <div>
          <p className="text-[11px] font-bold tracking-[0.18em] text-[#0b7f76] uppercase">Purchase orders</p>
          <h1 className="mt-1 text-2xl font-bold text-[#173d50] sm:text-3xl">ใบสั่งซื้อ</h1>
        </div>
        <PoSubnav staff={isPoStaff(actor)} />
      </div>
      {children}
    </div>
  )
}
