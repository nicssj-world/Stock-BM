import { idParamSchema } from '@/lib/purchase-orders/api-schemas'
import { requirePurchaseOrderActor } from '@/lib/server/auth'
import { cancelPurchaseOrder } from '@/lib/server/purchase-orders'
import { respond } from '@/lib/server/route'

// The orderer or an Admin cancels a confirmed order. Not reversible; the number stays in history.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const actor = await requirePurchaseOrderActor()
    const { id } = idParamSchema.parse(await params)
    await cancelPurchaseOrder(actor, id)
    return { ok: true }
  })
}
