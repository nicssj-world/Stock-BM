import { idParamSchema } from '@/lib/purchase-orders/api-schemas'
import { requirePurchaseOrderActor } from '@/lib/server/auth'
import { deletePurchaseOrderTemplate } from '@/lib/server/purchase-orders'
import { respond } from '@/lib/server/route'

// The creator or an Admin deletes a template. Orders keep the template name they were made with.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const actor = await requirePurchaseOrderActor()
    const { id } = idParamSchema.parse(await params)
    await deletePurchaseOrderTemplate(actor, id)
    return { ok: true }
  })
}
