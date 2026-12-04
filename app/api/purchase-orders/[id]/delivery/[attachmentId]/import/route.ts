import { z } from 'zod'
import { requireStockOperator } from '@/lib/server/auth'
import { importDeliveryForReceiving } from '@/lib/server/po-delivery'
import { assertReceivingEnabled } from '@/lib/server/receiving'
import { readJson, respond } from '@/lib/server/route'

const paramsSchema = z.object({ id: z.string().uuid(), attachmentId: z.string().uuid() })
const bodySchema = z.object({ vendorId: z.string().uuid('กรุณาเลือก Vendor ก่อน') }).strict()

// Parses the stored delivery note like a supplier Bill import. Read-only: no receipt, no stock.
export async function POST(request: Request, { params }: { params: Promise<{ id: string; attachmentId: string }> }) {
  return respond(async () => {
    const actor = await requireStockOperator()
    await assertReceivingEnabled()
    const { id, attachmentId } = paramsSchema.parse(await params)
    const { vendorId } = await readJson(request, bodySchema)
    return importDeliveryForReceiving(actor, id, attachmentId, vendorId)
  })
}
