import { requireStockOperator } from '@/lib/server/auth'
import { HttpError } from '@/lib/server/errors'
import { respond } from '@/lib/server/route'
import { getAdminClient } from '@/lib/supabase/admin'

// Active categories for creating items from a supplier Bill (Admin and Staff).
export async function GET() {
  return respond(async () => {
    await requireStockOperator()
    const { data, error } = await getAdminClient().from('bm_stock_categories').select('id,name').eq('is_active', true).order('name')
    if (error) throw new HttpError(500, 'โหลดหมวดสินค้าไม่สำเร็จ')
    return { categories: (data ?? []).map((row) => ({ id: String(row.id), name: String(row.name) })) }
  })
}
