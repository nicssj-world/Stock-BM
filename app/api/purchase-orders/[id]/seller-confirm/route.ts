import { idParamSchema, sellerConfirmSchema } from '@/lib/purchase-orders/api-schemas'
import { requirePurchaseOrderActor } from '@/lib/server/auth'
import { confirmPurchaseOrderAsSeller } from '@/lib/server/purchase-orders'
import { readJson, respond } from '@/lib/server/route'

// A sales representative acknowledges the current revision. Repeated calls keep the first acknowledgement.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const actor = await requirePurchaseOrderActor()
    const { id } = idParamSchema.parse(await params)
    const { expectedRevision } = await readJson(request, sellerConfirmSchema)
    return { confirmation: await confirmPurchaseOrderAsSeller(actor, id, expectedRevision) }
  })
}
