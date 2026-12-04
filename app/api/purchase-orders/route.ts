import { saveOrderSchema } from '@/lib/purchase-orders/api-schemas'
import { requirePurchaseOrderActor } from '@/lib/server/auth'
import { savePurchaseOrder } from '@/lib/server/purchase-orders'
import { readJson, respond } from '@/lib/server/route'

// Save a draft, confirm it, or revise a confirmed order before the seller acknowledges it.
// Draft save and confirmation share one database transaction; retries with the same clientKey resume the same order.
export async function POST(request: Request) {
  return respond(async () => {
    const actor = await requirePurchaseOrderActor()
    const input = await readJson(request, saveOrderSchema)
    return { order: await savePurchaseOrder(actor, input) }
  })
}
