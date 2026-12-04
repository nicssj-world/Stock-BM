// Synthetic integration fixtures only. Never substitute hospital mapping IDs.
export const syntheticIqcId=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
export function syntheticIqcFixture(){
 const id=syntheticIqcId
 const results={cd3:{analyteId:id(4),rawValue:'60.0000'},absCd3:{analyteId:id(5),rawValue:'800.0000'},cd4:{analyteId:id(6),rawValue:'12.3000'},absCd4:{analyteId:id(7),rawValue:'234.50000'}}
 const payload={contract:'lrc-stock-iqc-v1',instrumentId:id(1),assay:'3/4/45 + Truc',acquiredAt:'2026-12-03T08:09:10.123+07:00',control:{kind:'COE',lotNumber:'133',controlLotId:id(2)},trucount:{lotNumber:'SYN-T',stockLotId:id(3),beadsPerPellet:'50000'},results} as const
 const mapping={instrumentId:id(1),assay:payload.assay,responsibleActorId:id(8),control:{...payload.control,nativeLevel:'COE'},trucount:payload.trucount,analytes:{cd3:{analyteId:id(4),code:'%CD3'},absCd3:{analyteId:id(5),code:'AbsCD3'},cd4:{analyteId:id(6),code:'%CD4'},absCd4:{analyteId:id(7),code:'AbsCD4'}},requiredLevels:[]}
 const state={instrument:{id:id(1),is_active:true},equipment:{status:'active'},actor:{id:id(8),is_active:true,access_active:true,role:'Staff'},lot:{id:id(2),lot_number:'133',is_active:true,expiry_date:'2099-12-31',level:'COE'},trucount:{id:id(3),lot_number:'SYN-T'},analytes:Object.values(mapping.analytes).map(v=>({id:v.analyteId,code:v.code,data_type:'quantitative',scale:'linear' as const,is_active:true})),specs:[],plans:[],points:[]}
 return {payload,mapping,state}
}
