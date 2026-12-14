import { requireStockOperator } from '@/lib/server/auth'
import { respond } from '@/lib/server/route'
import { getStockHistory,stockHistoryParams } from '@/lib/server/stock-history'
export async function GET(request:Request){
  return respond(async()=>{const actor=await requireStockOperator();return getStockHistory(actor,stockHistoryParams.parse(Object.fromEntries(new URL(request.url).searchParams)))})
}
