import type { StockItem, StockWorkspace, StockLot } from './types'
import { stockItemMatchesVendor } from './stock-vendor-filter'
import { stockItemMatchesEquipment } from './stock-equipment-filter'
export type InventoryFilters={q?:string;status?:string;locationId?:string;vendorId?:string;equipmentId?:string}
export type InventorySort='code'|'name'|'usable-asc'|'usable-desc'|'expiry'|'status'
export function scopeItemLocation(item:StockItem,locationId='all'):StockItem{
  if(locationId==='all')return item
  const lots=item.lots.map(lot=>{
    const balances=lot.balances.filter(b=>b.locationId===locationId)
    const totalOnHand=balances.reduce((n,b)=>n+b.onHand,0)
    return {...lot,balances,totalOnHand,usableOnHand:lot.expiryState==='expired'?0:totalOnHand}
  }).filter(lot=>lot.totalOnHand>0 || lot.balances.length>0)
  // Minimum is a warehouse-wide threshold, not a per-location threshold.
  return {...item,lots,totalOnHand:lots.reduce((n,l)=>n+l.totalOnHand,0),usableOnHand:lots.reduce((n,l)=>n+l.usableOnHand,0)}
}
export function inventoryItemMatchesSearch(item:StockItem,q:string){
  const term=q.trim().toLowerCase()
  if(!term)return true
  return [item.itemCode,item.name,item.categoryName,item.catalogNo,item.manufacturerBarcode,
    ...item.lots.flatMap(lot=>[lot.lotNumber,lot.manufacturerBarcode,lot.internalQrToken])]
    .some(value=>value?.toLowerCase().includes(term))
}
export function filterInventoryItems(items:StockItem[],filters:InventoryFilters){
  const term=filters.q??'',status=filters.status??'all',location=filters.locationId??'all'
  return items.filter(item=>item.isActive&&stockItemMatchesVendor(item,filters.vendorId??'all')&&stockItemMatchesEquipment(item,filters.equipmentId??'all'))
    .map(item=>scopeItemLocation(item,location))
    .filter(item=>(location==='all'||item.totalOnHand>0||item.locationIds?.includes(location)||item.lots.length>0)&&inventoryItemMatchesSearch(item,term)&&
      (status==='all'||(status==='low'&&item.isLowStock)||(status==='out'&&item.usableOnHand<=0)||
      ((status==='expired'||status==='expiring')&&item.lots.some(lot=>lot.totalOnHand>0&&lot.expiryState===status))))
}
export function filterInventoryWorkspace(workspace:StockWorkspace,filters:InventoryFilters){
  const items=filterInventoryItems(workspace.items,filters),status=filters.status
  return {...workspace,items:items.map(item=>status==='expired'||status==='expiring'?{...item,lots:item.lots.filter(lot=>lot.expiryState===status && lot.totalOnHand>0)}:item)}
}
export function isVisibleLot(lot:StockLot,lotStatus:string,showEmpty=false){
  if(lot.totalOnHand<=0)return showEmpty && lotStatus!=='expired' && lotStatus!=='expiring'
  return lotStatus==='expired'||lotStatus==='expiring' ? lot.expiryState===lotStatus && lot.totalOnHand>0 : lot.expiryState!=='expired'
}
export function sortLotsFefo(lots:StockLot[]){
  return [...lots].sort((a,b)=>(Number(a.totalOnHand<=0)-Number(b.totalOnHand<=0))||
    (a.expiryDate??'9999-12-31').localeCompare(b.expiryDate??'9999-12-31')||a.lotNumber.localeCompare(b.lotNumber,'th',{numeric:true}))
}
export function inventoryStatus(item:StockItem){
  if(item.usableOnHand<=0)return 'OUT'
  if(item.lots.some(l=>l.totalOnHand>0&&l.expiryState==='expired'))return 'EXPIRED'
  if(item.isLowStock)return 'LOW'
  if(item.lots.some(l=>l.totalOnHand>0&&l.expiryState==='expiring'))return 'EXPIRING'
  return 'OK'
}
export function sortInventoryItems(items:StockItem[],sort:InventorySort){
  const rank={OUT:0,EXPIRED:1,LOW:2,EXPIRING:3,OK:4}
  const expiry=(item:StockItem)=>item.lots.filter(l=>l.totalOnHand>0&&l.expiryState!=='expired'&&l.expiryDate).map(l=>l.expiryDate!).sort()[0]??'9999-12-31'
  const code=(a:StockItem,b:StockItem)=>a.itemCode.localeCompare(b.itemCode,'th',{numeric:true})
  return [...items].sort((a,b)=>{
    const result=sort==='name'?a.name.localeCompare(b.name,'th'):sort==='usable-asc'?a.usableOnHand-b.usableOnHand:sort==='usable-desc'?b.usableOnHand-a.usableOnHand:sort==='expiry'?expiry(a).localeCompare(expiry(b)):sort==='status'?rank[inventoryStatus(a)]-rank[inventoryStatus(b)]:code(a,b)
    return result||code(a,b)
  })
}
export function lotActionLocations(lot:StockLot,locations:StockWorkspace['locations']){
  return lot.balances.filter(b=>b.onHand>0&&locations.some(l=>l.id===b.locationId&&l.isActive))
}
export function initialLotActionLocation(lot:StockLot,locations:StockWorkspace['locations']){
  const balances=lotActionLocations(lot,locations)
  return balances.length===1?balances[0].locationId:''
}
