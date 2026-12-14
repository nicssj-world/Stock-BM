import { requireStockOperator } from '@/lib/server/auth'
import { HttpError } from '@/lib/server/errors'
import { todayBangkok } from '@/lib/bm/rules'
import { buildBoxLabelsHtml, isBoxLabelTotal, isBoxLabelDate } from '@/lib/bm/box-label'

export async function GET(request: Request) {
  const headers = {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
    'Referrer-Policy': 'no-referrer',
  }
  try {
    const actor = await requireStockOperator()
    if (actor.role !== 'Admin' && actor.role !== 'Staff') throw new HttpError(403, 'Stock Staff or Admin permission required')
    const params = new URL(request.url).searchParams
    const raw = params.get('total') ?? ''
    const total = /^\d{1,3}$/.test(raw) ? Number(raw) : NaN
    if (!isBoxLabelTotal(total)) throw new HttpError(422, 'กรอกจำนวนทั้งหมด 1–200 กล่อง')
    const today = todayBangkok()
    const receivedDate = params.get('receivedDate') ?? today
    if (!isBoxLabelDate(receivedDate) || receivedDate > today) throw new HttpError(422, 'เลือกวันที่รับที่ถูกต้องและไม่เกินวันนี้')
    return new Response(buildBoxLabelsHtml(total, receivedDate), { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } })
  } catch (error) {
    return Response.json({ error: error instanceof HttpError ? error.message : 'ไม่สามารถสร้างฉลากกล่องได้' }, { status: error instanceof HttpError ? error.status : 500, headers })
  }
}
