import { requirePurchaseOrderActor } from '@/lib/server/auth'
import { HttpError } from '@/lib/server/errors'
import { buildPurchaseOrderWorkbook } from '@/lib/server/purchase-order-workbook'
import { getPurchaseOrder } from '@/lib/server/purchase-orders'
import { purchaseOrderFilename } from '@/lib/purchase-orders/rules'

export const runtime = 'nodejs'

const noStore = { 'Cache-Control': 'private, no-store' }
const unavailable = (status: number) => new Response(null, { status, headers: noStore })

// Confirmed or cancelled orders only, built from the saved snapshot (same access rule as the document page).
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requirePurchaseOrderActor()
    const order = await getPurchaseOrder(actor, (await params).id)
    if (!order || order.header.status === 'draft' || !order.header.poNumber) return unavailable(404)
    const bytes = await buildPurchaseOrderWorkbook(order.header, order.lines)
    const filename = purchaseOrderFilename(order.header.poNumber)
    return new Response(bytes, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${order.header.poNumber}.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        ...noStore,
      },
    })
  } catch (error) {
    return unavailable(error instanceof HttpError ? error.status : 500)
  }
}
