import { z } from 'zod'
import { requireStockAdmin } from '@/lib/server/auth'
import { readJson, respond } from '@/lib/server/route'
import { reverseStockTransaction } from '@/lib/server/stock'

const schema = z.object({ reason: z.string().trim().min(1).max(500), itemId: z.string().uuid().optional(), locationId: z.string().uuid().optional() })

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const actor = await requireStockAdmin()
    const input = await readJson(request, schema)
    return { stock: await reverseStockTransaction((await params).id, input.reason, actor, input.itemId, input.locationId) }
  })
}

