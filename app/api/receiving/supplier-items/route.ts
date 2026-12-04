import { supplierItemSchema } from '@/lib/stock/item-import-schemas'
import { requireStockOperator } from '@/lib/server/auth'
import { createItemFromSupplierRow } from '@/lib/server/item-import'
import { assertReceivingEnabled, getReceivingWorkspace } from '@/lib/server/receiving'
import { readJson, respond } from '@/lib/server/route'

// Creates a new Item Master entry from an unmatched supplier-Bill row, with the Vendor's RDTH/Material codes approved
// so this and later Bills match it. Duplicates are refused; the user links the existing item instead.
export async function POST(request: Request) {
  return respond(async () => {
    const actor = await requireStockOperator()
    await assertReceivingEnabled()
    const input = await readJson(request, supplierItemSchema)
    const itemId = await createItemFromSupplierRow(actor, input)
    return { itemId, receiving: await getReceivingWorkspace(actor) }
  })
}
