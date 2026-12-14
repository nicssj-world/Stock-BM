import type { StockItem, StockWorkspace, StockLot } from './types'
import { stockItemMatchesVendor } from './stock-vendor-filter'
import { stockItemMatchesEquipment } from './stock-equipment-filter'
export type InventoryFilters={q?:string;status?:string;locationId?:string;vendorId?:string;equipmentId?:string}
export function scopeItemLocation(item:StockItem,locationId='all'):StockItem{
  if(locationId==='all')return item
  const lots=item.lots.map(lot=>{
    const balances=lot.balances.filter(b=>b.locationId===locationId)
    const totalOnHand=balances.reduce((n,b)=>n+b.onHand,0)
    return {...lot,balances,totalOnHand,usableOnHand:lot.expiryState==='expired'?0:totalOnHand}
  }).filter(lot=>lot.totalOnHand>0)
  // Minimum is a warehouse-wide threshold, not a per-location threshold.
  return {...item,lots,totalOnHand:lots.reduce((n,l)=>n+l.totalOnHand,0),usableOnHand:lots.reduce((n,l)=>n+l.usableOnHand,0)}
}
export function filterInventoryItems(items:StockItem[],filters:InventoryFilters){
  const term=(filters.q??'').trim().toLowerCase(),status=filters.status??'all',location=filters.locationId??'all'
  return items.filter(item=>item.isActive&&stockItemMatchesVendor(item,filters.vendorId??'all')&&stockItemMatchesEquipment(item,filters.equipmentId??'all')&&(!term||`${item.itemCode} ${item.name} ${item.categoryName}`.toLowerCase().includes(term)))
    .map(item=>scopeItemLocation(item,location))
    .filter(item=>(location==='all'||item.totalOnHand>0)&&(status==='all'||(status==='low'&&item.isLowStock)||((status==='expired'||status==='expiring')&&item.lots.some(lot=>lot.totalOnHand>0&&lot.expiryState===status))))
}
export function filterInventoryWorkspace(workspace:StockWorkspace,filters:InventoryFilters){
  const items=filterInventoryItems(workspace.items,filters),status=filters.status
  return {...workspace,items:items.map(item=>status==='expired'||status==='expiring'?{...item,lots:item.lots.filter(lot=>lot.expiryState===status && lot.totalOnHand>0)}:item)}
}

export function isVisibleLot(lot:StockLot,lotStatus:string){
  return lotStatus==='expired'||lotStatus==='expiring' ? lot.expiryState===lotStatus && lot.totalOnHand>0 : lot.expiryState!=='expired'
}
