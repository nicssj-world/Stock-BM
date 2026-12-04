import {z} from 'zod'
import {describe,it,expect} from 'vitest'
import {evaluateReportCenterIqc} from './report-center-iqc-evaluation'
import {syntheticIqcFixture,syntheticIqcId as id} from './report-center-iqc-fixture'
describe('native CD4 receiver evaluation',()=>{
 it('keeps four normal raw strings, original time, native history behavior and no unselected analyte',()=>{
  const f=syntheticIqcFixture(),result=evaluateReportCenterIqc(f.payload,f.mapping,f.state)
  expect(result.rows.map(r=>r.rawValue)).toEqual(['60.0000','800.0000','12.3000','234.50000'])
  expect(result.rows.every(r=>r.status==='accepted'&&r.z===null)).toBe(true)
  expect(result.actorId).toBe(id(8));expect(result.updates).toEqual([])
 })
 it('holds missing mapping, changed/disabled references and unmet native per-run levels',()=>{
  const f=syntheticIqcFixture()
  for(const state of [{...f.state,actor:{...f.state.actor,role:'SalesRep'}},{...f.state,equipment:{status:'maintenance'}},{...f.state,lot:{...f.state.lot,is_active:false}},{...f.state,lot:{...f.state.lot,expiry_date:'2000-01-01'}},{...f.state,trucount:{...f.state.trucount,lot_number:'OTHER'}}])expect(()=>evaluateReportCenterIqc(f.payload,f.mapping,state)).toThrow()
  const plan={id:id(20),analyte_id:id(4),instrument_id:id(1),frequency:'per-run',required_levels:['COE','Low'],westgard_rules:[]}
  expect(()=>evaluateReportCenterIqc(f.payload,f.mapping,{...f.state,plans:[plan]})).toThrow('IQC_MAPPING')
  expect(()=>evaluateReportCenterIqc({...f.payload,acquiredAt:'2026-12-03T08:09:10.1234567+07:00'},f.mapping,f.state)).toThrow(z.ZodError)
 })
})
