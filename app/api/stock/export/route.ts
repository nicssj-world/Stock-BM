import { requireStockOperator } from '@/lib/server/auth'
import { buildBalancesCsv,buildMovementsCsv } from '@/lib/bm/csv'
import { filterInventoryWorkspace } from '@/lib/bm/stock-inventory-filter'
import { getStockWorkspace } from '@/lib/server/stock'
import { getStockHistory,stockHistoryParams } from '@/lib/server/stock-history'
import { z } from 'zod'
export async function GET(request:Request){
  const actor=await requireStockOperator()
  const searchParams=new URL(request.url).searchParams
  const report=searchParams.get('report'),scope=searchParams.get('scope')
  const locationId=searchParams.get('locationId')??'all',vendorId=searchParams.get('vendorId')??'all',equipmentId=searchParams.get('equipmentId')??'all'
  const status=searchParams.get('status')??'all',q=searchParams.get('q')??''
  const isId=(v:string)=>v==='all'||z.string().uuid().safeParse(v).success
  if(!isId(locationId)||!isId(vendorId)||!isId(equipmentId)||!['all','low','out','expired','expiring'].includes(status))return Response.json({error:'Invalid inventory filter'},{status:400})
  const stock=await getStockWorkspace(actor,{includeTransactions:false})
  const scoped=scope==='inventory'||vendorId!=='all'||equipmentId!=='all'
  const filtered=scoped?filterInventoryWorkspace(stock,{q:scope==='inventory'?q:'',status,locationId,vendorId,equipmentId}):stock
  let body:string
  if(report==='movements'){
    const raw=Object.fromEntries(searchParams)
    if(locationId==='all')delete raw.locationId
    if(scope==='inventory')delete raw.q
    const parsed=stockHistoryParams.safeParse(raw)
    if(!parsed.success)return Response.json({error:parsed.error.issues[0]?.message},{status:400})
    const result=await getStockHistory(actor,parsed.data,scoped?filtered.items.map(i=>i.id):undefined,true)
    body=buildMovementsCsv({...filtered,transactions:result.transactions})
  }else{
    body=buildBalancesCsv(scoped?filtered:filterInventoryWorkspace(stock,{locationId,vendorId,equipmentId,status,q}),{includeEmptyItems:status==='out',locationLabel:locationId==='all'?'All locations':stock.locations.find(l=>l.id===locationId)?.code})
  }
  const filename=report==='movements'?'bm-stock-movements.csv':'bm-stock-balances.csv'
  return new Response(body,{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="${filename}"`,'Cache-Control':'no-store'}})
}
