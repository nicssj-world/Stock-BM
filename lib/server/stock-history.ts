import 'server-only'
import type { BmActor, StockTransaction } from '@/lib/bm/types'
import { getAdminClient } from '@/lib/supabase/admin'
import { HttpError } from '@/lib/server/errors'
import { z } from 'zod'
export const stockHistoryParams = z.object({
  itemId: z.string().uuid().optional(),locationId: z.string().uuid().optional(),q: z.string().max(200).optional(),
  type: z.enum(['receive','issue','move','adjustment','reversal']).optional(),
  from: z.iso.date().optional(),to: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).max(1000000).default(1),pageSize: z.coerce.number().int().min(1).max(200).default(20),
}).refine(v=>!v.from||!v.to||v.from<=v.to,{message:'ช่วงวันที่ไม่ถูกต้อง'})
export type StockHistoryParams = z.infer<typeof stockHistoryParams>
export async function getStockHistory(actor:BmActor,params:StockHistoryParams,itemIds?:string[],all=false){
  const {data,error}=await getAdminClient().rpc('bm_stock_history_page',{
    p_item_ids:params.itemId?(itemIds?itemIds.filter(id=>id===params.itemId):[params.itemId]):itemIds??null,
    p_location_id:params.locationId??null,p_q:params.q??null,p_type:params.type??null,p_from:params.from??null,p_to:params.to??null,
    p_offset:all?0:(params.page-1)*params.pageSize,p_limit:all?null:params.pageSize,
  })
  if(error)throw new HttpError(400,error.message)
  const result=data as {total:number;transactions:StockTransaction[]}
  return {total:result.total,transactions:result.transactions.map(tx=>({...tx,canReverse:actor.role==='Admin'&&tx.canReverse}))}
}
