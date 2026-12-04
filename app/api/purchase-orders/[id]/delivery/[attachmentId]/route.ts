import { z } from 'zod'
import { requirePurchaseOrderActor } from '@/lib/server/auth'
import { HttpError } from '@/lib/server/errors'
import { deliveryDownloadUrl } from '@/lib/server/po-delivery'

const paramsSchema = z.object({ id: z.string().uuid(), attachmentId: z.string().uuid() })
const noStore = { 'Cache-Control': 'private, no-store' }

// Download through a 60-second signed URL, for anyone who may open the order.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; attachmentId: string }> }) {
  try {
    const actor = await requirePurchaseOrderActor()
    const parsed = paramsSchema.safeParse(await params)
    if (!parsed.success) throw new HttpError(404, 'ไม่พบเอกสาร')
    const url = await deliveryDownloadUrl(actor, parsed.data.id, parsed.data.attachmentId)
    return new Response(null, { status: 302, headers: { ...noStore, Location: url } })
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500
    return Response.json({ error: error instanceof HttpError ? error.message : 'ดาวน์โหลดไม่สำเร็จ' }, { status, headers: noStore })
  }
}
