import { randomUUID } from 'node:crypto'
import { reportCenterIqcPayload, qualification, assessReportCenterIqc } from './report-center-iqc-contract'
import { cd4ActiveStats, evaluateCd4Initial, evaluateCd4History } from '../iqc/cd4-evaluation'
import { WESTGARD_RULES, type WestgardRule } from '../iqc/westgard'
import { canUsePortalEquipmentStatus, normalizePortalEquipmentStatus } from '../equipment/portal-reference-status'
import type { ActiveLimit, AnalyteScale } from '../iqc/types'

export type NativeIqcState = {
 instrument: {id:string;is_active:boolean}|null
 equipment: {status:unknown}|null
 actor: {id:string;is_active:boolean;access_active:boolean;role:string}|null
 lot: {id:string;lot_number:string;is_active:boolean;expiry_date:string|null;level:string|null}|null
 trucount: {id:string;lot_number:string}|null
 analytes: {id:string;code:string;data_type:string;scale:AnalyteScale;is_active:boolean}[]
 specs: {analyte_id:string;assigned_mean:number|null;assigned_sd:number|null;lab_mean:number|null;lab_sd:number|null;lab_locked_at:string|null;active_limit:ActiveLimit}[]
 plans: {id:string;analyte_id:string;instrument_id:string;frequency:string;required_levels:string[];westgard_rules:string[]}[]
 points: {id:string;analyte_id:string;stat_value:number|null;status:string;is_voided:boolean;qualitative_value:string|null;when:string;instrument_id:string|null}[]
}
function canonicalTime(value:string){const fraction=value.match(/\.(\d+)/)?.[1]??'';if(fraction.length>6)throw new Error('IQC_TIME_PRECISION');return new Date(value).toISOString().slice(0,19)+'.'+fraction.padEnd(6,'0')+'Z'}
const rules=(value:string[])=>{const filtered=value.filter((v):v is WestgardRule=>WESTGARD_RULES.includes(v as WestgardRule));return filtered.length?filtered:[...WESTGARD_RULES]}
export function evaluateReportCenterIqc(input:unknown,mapping:unknown,state:NativeIqcState,now=new Date()) {
 const payload=reportCenterIqcPayload.parse(input),config=qualification.parse(mapping)
 const required=[...new Set(state.plans.filter(p=>p.instrument_id===payload.instrumentId&&p.frequency==='per-run').flatMap(p=>p.required_levels.filter(l=>l!=='__no_required_level__')))]
 if(assessReportCenterIqc(payload,{...config,requiredLevels:required}).state!=='input-qualified')throw new Error('IQC_MAPPING')
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bangkok',year:'numeric',month:'2-digit',day:'2-digit'}).format(now)
 if(!state.instrument?.is_active||state.instrument.id!==payload.instrumentId||!state.equipment||!canUsePortalEquipmentStatus(normalizePortalEquipmentStatus(state.equipment.status))||!state.actor?.is_active||!state.actor.access_active||!['Admin','Staff'].includes(state.actor.role)||state.actor.id!==config.responsibleActorId||!state.lot?.is_active||state.lot.id!==payload.control.controlLotId||state.lot.lot_number!==payload.control.lotNumber||state.lot.level!==config.control.nativeLevel||state.lot.expiry_date&&state.lot.expiry_date<today||state.trucount?.id!==payload.trucount.stockLotId||state.trucount.lot_number!==payload.trucount.lotNumber)throw new Error('IQC_REFERENCE')
 const rows=[],updates=[]
 for(const key of ['cd3','absCd3','cd4','absCd4'] as const){
  const value=payload.results[key],analyte=state.analytes.find(a=>a.id===value.analyteId)
  if(!analyte?.is_active||analyte.data_type!=='quantitative'||analyte.code!==config.analytes[key].code)throw new Error('IQC_ANALYTE')
  const spec=state.specs.find(s=>s.analyte_id===value.analyteId),stats=cd4ActiveStats(spec?{activeLimit:spec.active_limit,assignedMean:spec.assigned_mean,assignedSd:spec.assigned_sd,labMean:spec.lab_mean,labSd:spec.lab_sd,labLockedAt:spec.lab_locked_at}:undefined)
  const points=state.points.filter(p=>p.analyte_id===value.analyteId),plans=state.plans.filter(p=>p.analyte_id===value.analyteId),plan=plans.find(p=>p.instrument_id===payload.instrumentId)
  const initial=evaluateCd4Initial({numeric:Number(value.rawValue),scale:analyte.scale,stats,prior:points.filter(p=>!p.is_voided&&p.instrument_id===payload.instrumentId&&p.status!=='rejected'&&p.stat_value!=null).map(p=>({stat:Number(p.stat_value),when:p.when})),rules:plan?rules(plan.westgard_rules):undefined})
  const id=randomUUID(),row={id,analyteId:value.analyteId,rawValue:value.rawValue,statValue:initial.statValue,z:initial.z,violated:initial.violated,status:initial.status}
  const instruments=[...new Set([...points.map(p=>p.instrument_id??''),payload.instrumentId])],rulesByInstrument=new Map(instruments.map(instrument=>{const p=plans.find(p=>p.instrument_id===instrument);return [instrument,p?rules(p.westgard_rules):[...WESTGARD_RULES]]}))
  const history=evaluateCd4History({dataType:'quantitative',stats,points:[...points.map(p=>({id:p.id,when:p.when,statValue:p.stat_value,instrumentId:p.instrument_id,isVoided:p.is_voided})),{id,when:canonicalTime(payload.acquiredAt),statValue:initial.statValue,instrumentId:payload.instrumentId}],rulesByInstrument})
  const current=history.find(p=>p.id===id)!;rows.push({...row,z:current.z,violated:current.violated,status:current.status});updates.push(...history.filter(p=>p.id!==id))
 }
 return {runId:randomUUID(),rows,updates,actorId:config.responsibleActorId}
}
