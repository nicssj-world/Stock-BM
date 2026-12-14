import { describe,expect,it } from 'vitest'
import { summarizeHpvSites } from '../hpv/rules'
import { scopeItemLocation,filterInventoryItems,filterInventoryWorkspace,isVisibleLot,sortInventoryItems,sortLotsFefo,initialLotActionLocation } from './stock-inventory-filter'
import type { StockItem,StockWorkspace } from './types'
const item={id:'i',itemCode:'BM08',name:'MGP',categoryName:'Reagent',isActive:true,isLowStock:false,minimumStock:3,totalOnHand:9,usableOnHand:8,vendorIds:['v'],equipmentIds:['e'],lots:[{expiryState:'ok',balances:[{locationId:'a',onHand:4},{locationId:'b',onHand:4}],totalOnHand:8,usableOnHand:8},{expiryState:'expired',balances:[{locationId:'a',onHand:1}],totalOnHand:1,usableOnHand:0}]} as unknown as StockItem
describe('stock integrity',()=>{
  it('does not count reversed returns in HPV outstanding',()=>{
    const s=summarizeHpvSites([{siteId:'s',quantity:100}], [{siteId:'s',sampleCount:30}], [{siteId:'s',quantity:20,isReversed:true},{siteId:'s',quantity:10}])
    expect(s.s.returned).toBe(10);expect(s.s.outstanding).toBe(60)
  })
  it('uses location-scoped totals without changing global reorder status',()=>{
    const scoped=scopeItemLocation(item,'a')
    expect(scoped.totalOnHand).toBe(5);expect(scoped.usableOnHand).toBe(4);expect(scoped.isLowStock).toBe(false)
    expect(item.totalOnHand).toBe(9);expect(filterInventoryItems([item],{locationId:'b',status:'expired'})).toHaveLength(0)
  })
  it('keeps expired stock out of normal operations but visible in the explicit expiry filter',()=>{
    const expired=item.lots[1], usable=item.lots[0]
    expect(isVisibleLot(expired,'all')).toBe(false)
    expect(isVisibleLot(expired,'expired')).toBe(true)
    expect(isVisibleLot({...expired,totalOnHand:0},'expired')).toBe(false)
    expect(isVisibleLot(usable,'all')).toBe(true)
    expect(isVisibleLot(usable,'expired')).toBe(false)
    expect(isVisibleLot({...usable,expiryState:'expiring'},'expiring')).toBe(true)
  })
  it('hides empty lots by default, keeps history accessible and blocks automatic selection of ambiguous locations',()=>{
    const empty={...item.lots[0],lotNumber:'EMPTY',totalOnHand:0,expiryDate:'2030-01-01'}
    const usable={...item.lots[0],lotNumber:'ACTIVE',expiryDate:'2031-01-01'}
    expect(isVisibleLot(empty,'all')).toBe(false)
    expect(isVisibleLot(empty,'all',true)).toBe(true)
    expect(sortLotsFefo([empty,usable]).map(l=>l.lotNumber)).toEqual(['ACTIVE','EMPTY'])
    const locations=[{id:'a',isActive:true},{id:'b',isActive:true}] as StockWorkspace['locations']
    expect(initialLotActionLocation(usable,locations)).toBe('')
    expect(initialLotActionLocation({...usable,balances:[usable.balances[0]]},locations)).toBe('a')
  })
  it('searches lots and barcodes and keeps out-of-stock separate from the existing low threshold',()=>{
    const searched={...item,lots:[{...item.lots[0],lotNumber:'P13456',manufacturerBarcode:'123456'}]}
    expect(filterInventoryItems([searched],{q:'p13456'})).toHaveLength(1)
    expect(filterInventoryItems([searched],{q:'123456'})).toHaveLength(1)
    const empty={...item,id:'out',usableOnHand:0,totalOnHand:0,lots:[],isLowStock:true}
    expect(filterInventoryItems([item,empty],{status:'out'}).map(i=>i.id)).toEqual(['out'])
    expect(sortInventoryItems([item,empty],'status')[0].id).toBe('out')
  })
  it('applies combined search, vendor, equipment and location filters',()=>{
    expect(filterInventoryItems([item],{q:'bm08',vendorId:'v',equipmentId:'e',locationId:'b'})[0].totalOnHand).toBe(4)
    expect(filterInventoryItems([item],{equipmentId:'other'})).toHaveLength(0)
    const w={items:[item]} as StockWorkspace
    expect(filterInventoryWorkspace(w,{status:'expired',locationId:'a'}).items[0].lots).toHaveLength(1)
  })
})
