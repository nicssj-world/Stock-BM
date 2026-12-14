import {describe,it,expect,vi,beforeEach} from 'vitest'
import {syntheticIqcFixture,syntheticIqcId as id} from '../integrations/report-center-iqc-fixture'
import {hashReportCenterIqc} from '../integrations/report-center-iqc-contract'
const mock=vi.hoisted(()=>({rpc:vi.fn(),references:vi.fn()}))
vi.mock('server-only',()=>({}))
vi.mock('@/lib/supabase/admin',()=>({getAdminClient:()=>({rpc:mock.rpc})}))
vi.mock('./iqc',()=>({assertReportCenterIqcReferences:mock.references}))
import {reportCenterIqcHandler} from './report-center-iqc'
const token='s'.repeat(43),key='a'.repeat(64)
describe('IQC-only disabled machine receiver',()=>{
 beforeEach(()=>{vi.unstubAllEnvs();vi.stubEnv('LRC_IQC_RECEIVER_ENABLED','1');vi.stubEnv('LRC_IQC_RECEIVER_TOKEN',token);vi.stubEnv('LRC_IQC_QUALIFICATION',JSON.stringify([syntheticIqcFixture().mapping]));mock.rpc.mockReset();mock.references.mockReset()})
 const request=(payload:unknown=syntheticIqcFixture().payload,headers:Record<string,string>={},origin='https://synthetic.invalid')=>new Request(origin+'/api/integrations/report-center/iqc/'+key,{method:'PUT',headers:{authorization:'Bearer '+token,'content-type':'application/json',...headers},body:JSON.stringify(payload)})
 it('requires opt-in, HTTPS, a machine token and no browser credentials before database access',async()=>{
  vi.stubEnv('LRC_IQC_RECEIVER_ENABLED','0');expect((await reportCenterIqcHandler(request(),key)).status).toBe(503);vi.stubEnv('LRC_IQC_RECEIVER_ENABLED','1')
  for(const req of [request({}, {},'http://synthetic.invalid'),request({}, {origin:'https://synthetic.invalid'}),request({}, {cookie:'session=synthetic'}),request({}, {authorization:'Bearer '+'x'.repeat(43)})])expect((await reportCenterIqcHandler(req,key)).status).toBe(403)
  expect(mock.rpc).not.toHaveBeenCalled()
 })
 it('rejects patient fields and returns only a committed atomic receipt',async()=>{
  const f=syntheticIqcFixture(),receipt={contract:'lrc-stock-iqc-v1',externalKey:key,payloadHash:hashReportCenterIqc(f.payload),receipt:id(9),runId:id(10)}
  mock.rpc.mockImplementation(async(name:string)=>({data:name==='report_center_iqc_snapshot'?f.state:name==='report_center_iqc_commit'?receipt:null,error:null}))
  expect((await reportCenterIqcHandler(request({...f.payload,hn:'FORBIDDEN-SYNTHETIC'}),key)).status).toBe(400)
  const r=await reportCenterIqcHandler(request(),key);expect(r.status).toBe(200);expect(await r.json()).toEqual(receipt)
  const commit=mock.rpc.mock.calls.find(([name])=>name==='report_center_iqc_commit')![1];expect(commit.p_rows).toHaveLength(4);expect(commit.p_payload.results.absCd4.rawValue).toBe('234.50000')
 })
 it('replays an exact receipt and rejects a changed payload without creating another run',async()=>{
  const f=syntheticIqcFixture(),receipt={contract:'lrc-stock-iqc-v1',externalKey:key,payloadHash:hashReportCenterIqc(f.payload),receipt:id(9),runId:id(10)};mock.rpc.mockResolvedValue({data:receipt,error:null})
  expect((await reportCenterIqcHandler(request(),key)).status).toBe(200)
  const changed={...f.payload,results:{...f.payload.results,cd4:{...f.payload.results.cd4,rawValue:'13.0000'}}};expect((await reportCenterIqcHandler(request(changed),key)).status).toBe(409)
  expect(mock.rpc.mock.calls.every(([name])=>name==='report_center_iqc_receipt')).toBe(true)
 })
})
