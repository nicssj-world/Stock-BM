import { idParamSchema } from '@/lib/purchase-orders/api-schemas'
import { requirePurchaseOrderActor } from '@/lib/server/auth'
import { deletePurchaseOrderDraft } from '@/lib/server/purchase-orders'
import { respond } from '@/lib/server/route'

// Deletes the caller's own draft. Confirmed orders are never deleted; they are cancelled.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const actor = await requirePurchaseOrderActor()
    const { id } = idParamSchema.parse(await params)
    await deletePurchaseOrderDraft(actor, id)
    return { ok: true }
  })
}
