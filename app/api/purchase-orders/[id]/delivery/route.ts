import { DELIVERY_LIMIT } from '@/lib/purchase-orders/delivery'
import { idParamSchema } from '@/lib/purchase-orders/api-schemas'
import { requirePurchaseOrderActor } from '@/lib/server/auth'
import { HttpError } from '@/lib/server/errors'
import { uploadDeliveryFile } from '@/lib/server/po-delivery'
import { respond } from '@/lib/server/route'

export const runtime = 'nodejs'

// The acknowledging sales representative or an Admin attaches a delivery note (Excel) after acknowledgement.
// Files are evidence: no overwrite and no delete route.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    if (request.headers.get('sec-fetch-site') === 'cross-site') throw new HttpError(403, 'ไม่มีสิทธิ์แนบไฟล์')
    const actor = await requirePurchaseOrderActor()
    const { id } = idParamSchema.parse(await params)
    if (Number(request.headers.get('content-length') ?? 0) > DELIVERY_LIMIT + 65536) throw new HttpError(413, 'ไฟล์ต้องมีขนาดไม่เกิน 4 MB')
    const form = await request.formData().catch(() => null)
    const file = form?.get('file')
    if (!(file instanceof File)) throw new HttpError(400, 'เลือกไฟล์ Excel ขนาดไม่เกิน 4 MB')
    const attachment = await uploadDeliveryFile(actor, id, file)
    return { attachmentId: attachment.id }
  })
}
