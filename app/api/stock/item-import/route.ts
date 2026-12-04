import { requireStockOperator } from '@/lib/server/auth'
import { HttpError } from '@/lib/server/errors'
import { getItemImportWorkspace, ITEM_IMPORT_MAX_BYTES, stageItemImport } from '@/lib/server/item-import'
import { respond } from '@/lib/server/route'

export const runtime = 'nodejs'

export async function GET() {
  return respond(async () => getItemImportWorkspace(await requireStockOperator()))
}

// Stages a supplier Bill (.xlsx) for review. No Item Master row is created until the review is applied.
export async function POST(request: Request) {
  return respond(async () => {
    const actor = await requireStockOperator()
    if (Number(request.headers.get('content-length') ?? 0) > ITEM_IMPORT_MAX_BYTES + 65536) throw new HttpError(413, 'ไฟล์ต้องมีขนาดไม่เกิน 2 MB')
    const form = await request.formData().catch(() => null)
    const file = form?.get('file')
    const vendorId = String(form?.get('vendorId') ?? '')
    if (!/^[0-9a-f-]{36}$/i.test(vendorId)) throw new HttpError(400, 'กรุณาเลือก Vendor ก่อนนำเข้า')
    if (!(file instanceof File)) throw new HttpError(400, 'กรุณาเลือกไฟล์ Bill (.xlsx)')
    await stageItemImport(actor, vendorId, file)
    return getItemImportWorkspace(actor)
  })
}
