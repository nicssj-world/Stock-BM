import { z } from 'zod'
import { requireStockOperator } from '@/lib/server/auth'
import { cancelItemImport, getItemImportWorkspace } from '@/lib/server/item-import'
import { respond } from '@/lib/server/route'

// Discards an open review. Nothing in the Item Master changes.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const actor = await requireStockOperator()
    await cancelItemImport(actor, z.string().uuid().parse((await params).id))
    return getItemImportWorkspace(actor)
  })
}
