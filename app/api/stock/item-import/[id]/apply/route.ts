import { z } from 'zod'
import { applyImportSchema } from '@/lib/stock/item-import-schemas'
import { requireStockOperator } from '@/lib/server/auth'
import { applyItemImport, getItemImportWorkspace } from '@/lib/server/item-import'
import { readJson, respond } from '@/lib/server/route'

// Creates the reviewed new items in one transaction; any conflict stops the whole import.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const actor = await requireStockOperator()
    const id = z.string().uuid().parse((await params).id)
    const { edits } = await readJson(request, applyImportSchema)
    const created = await applyItemImport(actor, id, edits)
    return { created, workspace: await getItemImportWorkspace(actor) }
  })
}
