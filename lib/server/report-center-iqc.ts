import 'server-only'
import {timingSafeEqual} from 'node:crypto'
import {z} from 'zod'
import {getAdminClient} from '@/lib/supabase/admin'
import {reportCenterIqcPayload,hashReportCenterIqc,qualification} from '@/lib/integrations/report-center-iqc-contract'
import {evaluateReportCenterIqc,type NativeIqcState} from '@/lib/integrations/report-center-iqc-evaluation'
import {assertReportCenterIqcReferences} from './iqc'

const keySchema=z.string().regex(/^[a-f0-9]{64}$/)
const receiptSchema=z.object({contract:z.literal('lrc-stock-iqc-v1'),externalKey:keySchema,payloadHash:keySchema,receipt:z.uuid(),runId:z.uuid()}).strict()
async function rpc(name:string,args:Record<string,unknown>){const {data,error}=await getAdminClient().rpc(name,args);if(error)throw new Error(error.code==='23505'?'CONFLICT':error.code==='40001'?'STALE':'DATABASE_UNAVAILABLE');return data}
export async function reportCenterIqcHandler(request:Request,key:string){
 const response=(value:unknown,status=200)=>Response.json(value,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}})
 try{
  if(process.env.LRC_IQC_RECEIVER_ENABLED!=='1')return response({error:'RECEIVER_DISABLED'},503)
  if(new URL(request.url).protocol!=='https:'||request.headers.has('origin')||request.headers.has('cookie'))return response({error:'MACHINE_AUTH_REQUIRED'},403)
  const expected=process.env.LRC_IQC_RECEIVER_TOKEN,received=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1]
  if(!expected||!/^[A-Za-z0-9_-]{43}$/.test(expected)||!received||!timingSafeEqual(Buffer.from(expected),Buffer.from(received)))return response({error:'MACHINE_AUTH_REQUIRED'},403)
  keySchema.parse(key)
  if(!['PUT','GET'].includes(request.method))return response({error:'METHOD_NOT_ALLOWED'},405)
  const previous=await rpc('report_center_iqc_receipt',{p_key:key})
  if(request.method==='GET')return previous?response(receiptSchema.parse(previous)):response({error:'NOT_FOUND'},404)
  if(!request.headers.get('content-type')?.startsWith('application/json'))return response({error:'INVALID_BODY'},400)
  const reader=request.body?.getReader();if(!reader)return response({error:'INVALID_BODY'},400)
  const chunks:Uint8Array[]=[];let size=0
  while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>16384){await reader.cancel();return response({error:'INVALID_BODY'},413)}chunks.push(value)}
  const payload=reportCenterIqcPayload.parse(JSON.parse(Buffer.concat(chunks).toString('utf8'))),hash=hashReportCenterIqc(payload)
  if(previous){const receipt=receiptSchema.parse(previous);if(receipt.payloadHash!==hash)return response({error:'CONFLICT'},409);return response(receipt)}
  const mappings=z.array(qualification).max(100).parse(JSON.parse(process.env.LRC_IQC_QUALIFICATION??'[]')),found=mappings.filter(m=>m.instrumentId===payload.instrumentId&&m.assay===payload.assay&&m.control.kind===payload.control.kind&&m.control.controlLotId===payload.control.controlLotId)
  if(found.length!==1)return response({error:'MAPPING_UNCONFIGURED'},503)
  const mapping=found[0],analytes=Object.values(payload.results).map(v=>v.analyteId)
  await assertReportCenterIqcReferences(payload.instrumentId,payload.control.controlLotId,analytes)
  const state=await rpc('report_center_iqc_snapshot',{p_instrument:payload.instrumentId,p_control:payload.control.controlLotId,p_analytes:analytes,p_actor:mapping.responsibleActorId,p_trucount:payload.trucount.stockLotId}) as NativeIqcState
  const evaluated=evaluateReportCenterIqc(payload,mapping,state)
  const saved=receiptSchema.parse(await rpc('report_center_iqc_commit',{p_key:key,p_hash:hash,p_payload:payload,p_actor:evaluated.actorId,p_expected:state,p_run:evaluated.runId,p_rows:evaluated.rows,p_updates:evaluated.updates}))
  if(saved.payloadHash!==hash||saved.externalKey!==key)throw new Error('DATABASE_UNAVAILABLE')
  return response(saved)
 }catch(e){const code=e instanceof Error?e.message:'';return response({error:code==='CONFLICT'?'CONFLICT':code==='STALE'?'STALE':e instanceof z.ZodError||e instanceof SyntaxError?'INVALID_BODY':code.startsWith('IQC_')?'QUALIFICATION_HOLD':'RECEIVER_UNAVAILABLE'},code==='CONFLICT'||code==='STALE'?409:e instanceof z.ZodError||e instanceof SyntaxError?400:503)}
}
