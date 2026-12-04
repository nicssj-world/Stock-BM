import { saveTemplateSchema } from '@/lib/purchase-orders/api-schemas'
import { requirePurchaseOrderActor } from '@/lib/server/auth'
import { savePurchaseOrderTemplate } from '@/lib/server/purchase-orders'
import { readJson, respond } from '@/lib/server/route'

// A template is a named, ordered list of items; numbers are always read fresh when it is used.
export async function POST(request: Request) {
  return respond(async () => {
    const actor = await requirePurchaseOrderActor()
    const input = await readJson(request, saveTemplateSchema)
    return { id: await savePurchaseOrderTemplate(actor, input) }
  })
}
