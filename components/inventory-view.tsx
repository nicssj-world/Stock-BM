'use client'

import { useEffect, useMemo, useState } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, FileDown, History, MoveRight, PackageCheck, PackageSearch, Pencil, Printer, Trash2, X, SlidersHorizontal, ChevronDown } from 'lucide-react'
import type { BmActor, StockItem, StockLot, StockWorkspace } from '@/lib/bm/types'
import { formatDate, formatQuantity, daysUntil } from '@/lib/bm/rules'
import { filterInventoryItems, isVisibleLot, sortInventoryItems, sortLotsFefo, initialLotActionLocation, lotActionLocations, type InventorySort } from '@/lib/bm/stock-inventory-filter'
import { StockHistoryPanel } from '@/components/stock-history-panel'
import { printLotLabel } from '@/lib/bm/label-print'
import { api, Button, Card, Field, Input, Notice, PageHeader, Select } from '@/components/ui'
import { Pagination, usePagination } from '@/components/pagination'
import { StockMetric, StockMetricStrip, StockModuleShell, StockPanelTitle } from '@/components/stock-module-shell'
import { DiscardExpiredDialog } from '@/components/discard-expired-dialog'
import { BoxLabelDialog } from '@/components/box-label-dialog'

const INVENTORY_PREFS_KEY = 'bm-stock:inventory-preferences:v1'
const SORT_OPTIONS: {value:InventorySort;label:string}[] = [{value:'code',label:'รหัสสินค้า'},{value:'name',label:'ชื่อสินค้า'},{value:'usable-asc',label:'จำนวนพร้อมใช้ น้อย→มาก'},{value:'usable-desc',label:'จำนวนพร้อมใช้ มาก→น้อย'},{value:'expiry',label:'วันหมดอายุใกล้สุด'},{value:'status',label:'สถานะเร่งด่วน'}]

export function InventoryView({ actor, initialData, defaultLocationId }: { actor: BmActor; initialData: StockWorkspace; defaultLocationId?: string }) {
  const [data, setData] = useState(initialData)
  const [selectedItemId, setSelectedItemId] = useState(initialData.items[0]?.id ?? '')
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('all')
  const [locationFilter, setLocationFilter] = useState(defaultLocationId && initialData.locations.some((location) => location.id === defaultLocationId) ? defaultLocationId : 'all')
  const [vendorFilter, setVendorFilter] = useState('all')
  const [equipmentFilter,setEquipmentFilter]=useState('all')
  const [sort,setSort]=useState<InventorySort>('code')
  const [pageSize,setPageSize]=useState(25)
  const [filtersOpen,setFiltersOpen]=useState(false)
  const [exportOpen,setExportOpen]=useState(false)
  const [showEmpty,setShowEmpty]=useState(false)
  const [prefsReady,setPrefsReady]=useState(false)
  useEffect(()=>{
    const timer=window.setTimeout(()=>{
      setPageSize(window.matchMedia('(min-width:1280px)').matches?25:10)
      try{
        const saved=JSON.parse(localStorage.getItem(INVENTORY_PREFS_KEY+':'+actor.id)??'{}')
        if(['all','low','out','expired','expiring'].includes(saved.status))setStatus(saved.status)
        if(saved.locationId==='all'||initialData.locations.some(l=>l.id===saved.locationId))setLocationFilter(saved.locationId)
        if(saved.vendorId==='all'||initialData.vendorOptions?.some(v=>v.id===saved.vendorId))setVendorFilter(saved.vendorId)
        if(saved.equipmentId==='all'||initialData.equipmentOptions?.some(e=>e.id===saved.equipmentId))setEquipmentFilter(saved.equipmentId)
        if(SORT_OPTIONS.some(o=>o.value===saved.sort))setSort(saved.sort)
        if([10,25,50].includes(saved.pageSize))setPageSize(saved.pageSize)
      }catch{/* Preferences are optional. */}
      setPrefsReady(true)
    },0)
    return()=>window.clearTimeout(timer)
  },[actor.id,initialData])
  useEffect(()=>{
    if(!prefsReady)return
    try{localStorage.setItem(INVENTORY_PREFS_KEY+':'+actor.id,JSON.stringify({status,locationId:locationFilter,vendorId:vendorFilter,equipmentId:equipmentFilter,sort,pageSize}))}catch{/* Storage is optional. */}
  },[prefsReady,actor.id,status,locationFilter,vendorFilter,equipmentFilter,sort,pageSize])
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null)
  const [actionLot, setActionLot] = useState<{ item: StockItem; lot: StockLot } | null>(null)
  const [editLot, setEditLot] = useState<{ item: StockItem; lot: StockLot } | null>(null)
  const [discardLot, setDiscardLot] = useState<{ item: StockItem; lot: StockLot } | null>(null)
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false)
  const [boxLabelOpen,setBoxLabelOpen]=useState(false)

  const visibleItems = useMemo(() => sortInventoryItems(filterInventoryItems(data.items, { q, status, locationId:locationFilter, vendorId:vendorFilter,equipmentId:equipmentFilter }),sort), [data.items, locationFilter, q, status, vendorFilter,equipmentFilter,sort])
  const itemPagination = usePagination(visibleItems.length, pageSize)
  const outCount=data.items.filter(i=>i.isActive&&i.usableOnHand<=0).length
  const activeFilterCount=[status,locationFilter,vendorFilter,equipmentFilter].filter(v=>v!=='all').length
  const pagedItems = visibleItems.slice(itemPagination.start, itemPagination.end)
  const selectedItem = pagedItems.find((item) => item.id === selectedItemId) ?? pagedItems[0] ?? null

  function selectItem(item: StockItem) {
    setSelectedItemId(item.id)
    const index = visibleItems.findIndex((candidate) => candidate.id === item.id)
    if (index >= 0) itemPagination.setPage(Math.floor(index / pageSize) + 1)
  }

  function filterByStatus(nextStatus: string) {
    setStatus(nextStatus)
    itemPagination.setPage(1)
  }

  function exportHref(report: 'balances' | 'movements') {
    return '/api/stock/export?' + new URLSearchParams({ report, scope:'inventory', q, status, locationId:locationFilter, vendorId:vendorFilter,equipmentId:equipmentFilter })
  }
  function clearFilters(){
    setQ('');setStatus('all');setLocationFilter('all');setVendorFilter('all');setEquipmentFilter('all');setSort('code');itemPagination.setPage(1)
  }
  function selectMetric(nextStatus:string){clearFilters();setStatus(nextStatus)}
  function onHistorySaved(stock:StockWorkspace) { setData(stock);setNotice({tone:'success',text:'Reverse transaction แล้ว'}) }
  function onHistoryError(text:string) { setNotice({tone:'danger',text}) }

  return (
    <StockModuleShell className="pb-28 lg:pb-0">
      <PageHeader
        eyebrow="Stock control / live balance"
        title="คลังน้ำยา / Inventory"
        description="ยอด On hand / Usable ตาม Location ที่เลือก · Minimum และ LOW เป็นเกณฑ์ทั้งคลัง"
        actions={<div className="flex flex-wrap gap-2"><Button onClick={() => { window.location.href = '/receiving' }}><ArrowDownToLine className="size-4" /> ตรวจรับเอกสาร</Button><Button variant="secondary" onClick={() => { window.location.href = '/movements?mode=receive' }}><ArrowDownToLine className="size-4" /> รับเข้าตรง</Button><Button variant="secondary" onClick={() => { window.location.href = '/movements?mode=issue' }}><ArrowUpFromLine className="size-4" /> ตัด stock</Button>{actor.role==='Admin'||actor.role==='Staff'?<Button variant="secondary" onClick={()=>setBoxLabelOpen(true)}><Printer className="size-4"/> พิมพ์ฉลากกล่อง</Button>:null}{actor.role === 'Admin' ? <Button variant="ghost" onClick={() => { window.location.href = '/inventory/qr' }}><Printer className="size-4" /> QR</Button> : null}</div>}
      />
      <p className="text-xs font-semibold text-[#55727c]">ภาพรวมทั้งคลัง · Low stock รวม Out of stock · คลิกการ์ดเพื่อล้างตัวกรองและดูสถานะ</p>
      <StockMetricStrip five>
        <StockMetric label="Active items" value={data.activeItemCount} detail="รายการที่เปิดใช้งาน" tone="neutral" onClick={() => selectMetric('all')} active={status === 'all'} />
        <StockMetric label="Out of stock" value={outCount} detail="ไม่มีจำนวนพร้อมใช้" tone={outCount?'danger':'ok'} onClick={()=>selectMetric('out')} active={status==='out'} />
        <StockMetric label="Low stock" value={data.lowStockItemCount} detail="ถึงหรือต่ำกว่าขั้นต่ำ" tone={data.lowStockItemCount ? 'danger' : 'ok'} onClick={() => selectMetric('low')} active={status === 'low'} />
        <StockMetric label="Expiring" value={data.expiringLotCount} detail="lot ใกล้หมดอายุ" tone={data.expiringLotCount ? 'warning' : 'ok'} onClick={() => selectMetric('expiring')} active={status === 'expiring'} />
        <StockMetric label="Expired" value={data.expiredLotCount} detail="lot หมดอายุคงเหลือ" tone={data.expiredLotCount ? 'danger' : 'ok'} onClick={() => selectMetric('expired')} active={status === 'expired'} />
      </StockMetricStrip>
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <Card className="overflow-hidden rounded-xl">
        <div className="space-y-2 border-b border-[#e0e9ea] bg-[#f8fcfb] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-40 flex-1"><PackageSearch className="absolute top-2.5 left-3 size-4 text-[#8ca1a5]"/><Input aria-label="ค้นสินค้า" value={q} onChange={e=>{setQ(e.target.value);itemPagination.setPage(1)}} className="pl-9" placeholder="ค้นรหัส, ชื่อ, Lot, Barcode"/></div>
            <Button variant="secondary" aria-expanded={filtersOpen} className="xl:hidden" onClick={()=>setFiltersOpen(v=>!v)}><SlidersHorizontal className="size-4"/> Filter{activeFilterCount?' ('+activeFilterCount+')':''}</Button>
            <div className="relative shrink-0"><Button variant="secondary" aria-expanded={exportOpen} onClick={()=>setExportOpen(v=>!v)}><FileDown className="size-4"/> Export <ChevronDown className="size-3"/></Button>
              {exportOpen?<div className="absolute right-0 top-full z-20 mt-1 min-w-48 rounded-lg border border-[#d6e2e3] bg-white p-1 shadow-lg">
                <button type="button" className="block w-full rounded p-2 text-left text-sm hover:bg-[#edf7f5]" onClick={()=>{setExportOpen(false);window.location.href=exportHref('balances')}}>ยอดคงเหลือ (CSV)</button>
                <button type="button" className="block w-full rounded p-2 text-left text-sm hover:bg-[#edf7f5]" onClick={()=>{setExportOpen(false);window.location.href=exportHref('movements')}}>ประวัติรับ-จ่าย (CSV)</button>
              </div>:null}
            </div>
          </div>
          <div className={`grid-cols-2 gap-2 xl:grid xl:grid-cols-4 ${filtersOpen?'grid':'hidden'}`}>
            <Select aria-label="สถานะ" value={status} onChange={e=>filterByStatus(e.target.value)}><option value="all">ทุกสถานะ</option><option value="out">Out of stock</option><option value="low">Low stock</option><option value="expiring">Expiring</option><option value="expired">Expired</option></Select>
            <Select aria-label="เครื่องตรวจ" value={equipmentFilter} onChange={e=>{setEquipmentFilter(e.target.value);itemPagination.setPage(1)}}><option value="all">ทุกเครื่องตรวจ</option>{(data.equipmentOptions??[]).map(e=><option key={e.id} value={e.id}>{e.code} · {e.name}</option>)}</Select>
            <Select aria-label="Vendor" value={vendorFilter} onChange={e=>{setVendorFilter(e.target.value);itemPagination.setPage(1)}}><option value="all">ทุก Vendor</option>{(data.vendorOptions??[]).map(v=><option key={v.id} value={v.id}>{v.code} · {v.name}{v.isActive?'':' (inactive)'}</option>)}</Select>
            <Select aria-label="Location" value={locationFilter} onChange={e=>{setLocationFilter(e.target.value);itemPagination.setPage(1)}}><option value="all">ทุก Location</option>{data.locations.map(l=><option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}</Select>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 text-xs text-[#55727c]"><span className="font-bold">{visibleItems.length} จาก {data.activeItemCount} รายการ</span> · {locationFilter==='all'?'ทุก Location':data.locations.find(l=>l.id===locationFilter)?.code}{activeFilterCount?' · กรอง '+activeFilterCount+' เงื่อนไข':''} {activeFilterCount||q?<button type="button" className="ml-1 font-semibold text-[#0b7f76] underline" onClick={clearFilters}>ล้างตัวกรอง</button>:null}</div>
            <div className="flex items-center gap-2"><Select aria-label="เรียงตาม" className="h-8 max-w-48 text-xs" value={sort} onChange={e=>{setSort(e.target.value as InventorySort);itemPagination.setPage(1)}}>{SORT_OPTIONS.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</Select><Select aria-label="จำนวนต่อหน้า" className="h-8 w-24 text-xs" value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));itemPagination.setPage(1)}}>{[10,25,50].map(n=><option key={n} value={n}>{n} / หน้า</option>)}</Select></div>
          </div>
        </div>
        <MobileInventoryList
          items={pagedItems}
          lotStatus={status}
          showEmpty={showEmpty} onShowEmpty={setShowEmpty}
          selectedItemId={selectedItem?.id ?? ''}
          onSelect={(id) => {
            const item = visibleItems.find((candidate) => candidate.id === id)
            if (item) selectItem(item)
          }}
          onLotAction={setActionLot}
          onOpenDetail={() => setMobileDetailOpen(true)}
        />
        {visibleItems.length > pageSize ? <div className="border-t border-[#e0e9ea] xl:hidden"><Pagination {...itemPagination} total={visibleItems.length} onChange={itemPagination.setPage} /></div> : null}
        <div data-testid="inventory-desktop-workspace" className="hidden xl:grid xl:h-[clamp(320px,68dvh,800px)] xl:grid-cols-[minmax(380px,0.78fr)_minmax(0,1.22fr)] xl:grid-rows-[minmax(0,1fr)]">
          <div className="flex min-h-0 min-w-0 flex-col border-r border-[#e0e9ea]">
            <div className="shrink-0"><StockPanelTitle eyebrow="Inventory navigator" title={`${visibleItems.length} items`} action={<span className="text-xs text-[#789097]">หน้า {itemPagination.page}/{itemPagination.pageCount}</span>} /></div>
            <div key={JSON.stringify([itemPagination.page,pageSize,q,status,locationFilter,vendorFilter,equipmentFilter,sort])} data-testid="inventory-item-scroll" role="region" aria-label="รายการสินค้า" tabIndex={0} className="min-h-0 flex-1 overflow-y-auto overscroll-contain focus-visible:outline-2 focus-visible:outline-[#0b7f76]">
            <table className="w-full table-fixed text-left text-sm">
              <colgroup><col className="w-[46%]" /><col className="w-[12%]" /><col className="w-[12%]" /><col className="w-[17%]" /><col className="w-[13%]" /></colgroup>
              <thead className="sticky top-0 z-10 bg-[#f7fafa] text-[10px] tracking-[0.08em] text-[#779097] uppercase"><tr><th className="px-3 py-2.5">Item</th><th className="px-1.5 py-2.5 text-right">On hand</th><th className="px-1.5 py-2.5 text-right">Usable</th><th className="px-2 py-2.5">Minimum</th><th className="px-2 py-2.5 text-center">Status</th></tr></thead>
              <tbody className="divide-y divide-[#edf2f2]">
                {pagedItems.map((item) => <tr key={item.id} onClick={() => selectItem(item)} className={`cursor-pointer transition hover:bg-[#f6fbfa] ${selectedItem?.id === item.id ? 'bg-[#eef9f7]' : ''}`}>
                  <td className="px-3 py-3"><p className="mono text-xs font-bold text-[#173d50]">{item.itemCode}</p><p className="mt-1 truncate font-semibold text-[#55727c]" title={item.name}>{item.name}</p><p className="mt-0.5 truncate text-[10px] text-[#91a3a7]">{item.categoryName}{item.isActive ? '' : ' · INACTIVE'}</p></td>
                  <td className="mono whitespace-nowrap px-1.5 py-3 text-right font-bold text-[#355b66]">{formatQuantity(item.totalOnHand)}</td>
                  <td className={`mono whitespace-nowrap px-1.5 py-3 text-right font-bold ${item.isLowStock ? 'text-[#be3d49]' : 'text-[#0b7f76]'}`}>{formatQuantity(item.usableOnHand)}</td>
                  <td className="whitespace-nowrap px-2 py-3 text-xs text-[#7e9297]">{formatQuantity(item.minimumStock)} {item.unit}</td>
                  <td className="px-2 py-3 text-center"><ItemStatus item={item} /></td>
                </tr>)}
              </tbody>
            </table>
            {!visibleItems.length ? <p className="px-4 py-14 text-center text-sm text-[#91a4a9]">ไม่พบรายการ</p> : null}
            </div>
            {visibleItems.length > pageSize ? <div className="shrink-0"><Pagination {...itemPagination} total={visibleItems.length} onChange={itemPagination.setPage} /></div> : null}
          </div>
          <div key={selectedItem?.id ?? "empty"} data-testid="inventory-detail-scroll" role="region" aria-label="รายละเอียดสินค้าและ Lot" tabIndex={0} className="min-h-0 min-w-0 overflow-y-auto overscroll-contain focus-visible:outline-2 focus-visible:outline-[#0b7f76]"><StockDetail lotStatus={status} showEmpty={showEmpty} onShowEmpty={setShowEmpty} actor={actor} item={selectedItem} locationFilter={locationFilter} refreshKey={data} locations={data.locations} onHistorySaved={onHistorySaved} onHistoryError={onHistoryError} onLotAction={setActionLot} onEditLot={setEditLot} /></div>
        </div>
      </Card>
      {boxLabelOpen?<BoxLabelDialog onClose={()=>setBoxLabelOpen(false)}/>:null}
      {mobileDetailOpen && selectedItem ? <MobileItemDetailDrawer lotStatus={status} showEmpty={showEmpty} onShowEmpty={setShowEmpty} actor={actor} item={selectedItem} locationFilter={locationFilter} refreshKey={data} locations={data.locations} onHistorySaved={onHistorySaved} onHistoryError={onHistoryError} onLotAction={setActionLot} onEditLot={setEditLot} onClose={() => setMobileDetailOpen(false)} /> : null}
      {actionLot ? <LotActionSheet key={actionLot.lot.id} actor={actor} item={actionLot.item} lot={actionLot.lot} locations={data.locations} onEdit={() => { setEditLot(actionLot); setActionLot(null) }} onDiscard={() => { const fullItem=data.items.find(i=>i.id===actionLot.item.id);const fullLot=fullItem?.lots.find(l=>l.id===actionLot.lot.id);if(fullItem && fullLot)setDiscardLot({item:fullItem,lot:fullLot});setActionLot(null) }} onClose={() => setActionLot(null)} /> : null}
      {discardLot ? <DiscardExpiredDialog item={discardLot.item} lot={discardLot.lot} onClose={() => setDiscardLot(null)} onDone={(stock, text) => { setData(stock); setDiscardLot(null); setNotice({ tone: 'success', text }) }} /> : null}
      {editLot ? <LotEditDialog item={editLot.item} lot={editLot.lot} onClose={() => setEditLot(null)} onSaved={(stock) => { setData(stock); setEditLot(null); setNotice({ tone: 'success', text: 'แก้ไข Lot และวันหมดอายุทั้งระบบแล้ว' }) }} onError={(text) => setNotice({ tone: 'danger', text })} /> : null}
    </StockModuleShell>
  )
}

function MobileInventoryList({
  items,
  lotStatus,
  showEmpty,onShowEmpty,
  selectedItemId,
  onSelect,
  onLotAction,
  onOpenDetail,
}: {
  items: StockItem[]
  lotStatus: string
  showEmpty:boolean
  onShowEmpty:(value:boolean)=>void
  selectedItemId: string
  onSelect: (id: string) => void
  onLotAction: (value: { item: StockItem; lot: StockLot }) => void
  onOpenDetail: () => void
}) {
  return (
    <div className="grid gap-2 p-3 xl:hidden">
      {items.map((item) => {
        const selected = item.id === selectedItemId
        return (
          <div key={item.id} className={`rounded-md border ${selected ? 'border-[#0b7f76] bg-[#f5fcfb]' : 'border-[#d8e6e6] bg-white'}`}>
            <button type="button" onClick={() => onSelect(item.id)} className="flex min-h-20 w-full items-center justify-between gap-3 px-3 py-3 text-left">
              <span className="min-w-0">
                <span className="mono block text-xs font-bold text-[#173d50]">{item.itemCode}</span>
                <span className="mt-0.5 block font-semibold text-[#55727c]">{item.name}</span>
                <span className="mt-0.5 block text-[11px] text-[#91a3a7]">{item.categoryName}</span>
              </span>
              <span className="shrink-0 text-right">
                <span className={`mono block text-lg font-bold ${item.isLowStock ? 'text-[#be3d49]' : 'text-[#0b7f76]'}`}>{formatQuantity(item.usableOnHand)}</span>
                <span className="block text-[10px] font-semibold text-[#789097]">พร้อมใช้ {item.unit}</span><ItemStatus item={item}/>
              </span>
            </button>
            {selected ? (
              <div className="border-t border-[#dce8e9] px-3 py-2">
                <button type="button" onClick={onOpenDetail} className="mb-2 flex w-full items-center justify-between rounded-md border border-[#cfe2df] bg-[#f1faf8] px-3 py-2 text-left text-xs font-bold text-[#08766e]"><span>ดูรายละเอียด item</span><span>Lots · ledger · info</span></button>
                <EmptyLotToggle item={item} lotStatus={lotStatus} showEmpty={showEmpty} onChange={onShowEmpty}/>
                <div className="grid gap-2">
                  {sortLotsFefo(item.lots.filter((lot) => isVisibleLot(lot, lotStatus, showEmpty))).map((lot) => (
                    <button key={lot.id} type="button" onClick={() => onLotAction({ item, lot })} className="rounded-md border border-[#e1eaeb] bg-white px-3 py-2 text-left">
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0">
                          <span className="mono block truncate text-sm font-bold text-[#173d50]">{lot.lotNumber}</span>
                          <span className="mt-0.5 block text-xs text-[#789097]">EXP {formatDate(lot.expiryDate)}</span>
                        </span>
                        {lot.totalOnHand<=0?<span className="text-xs text-[#789097]">หมดแล้ว</span>:<ExpiryBadge state={lot.expiryState}/>}
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="mono font-bold text-[#315763]">{formatQuantity(lot.totalOnHand)} {item.unit}</span>
                        <span className="text-xs font-semibold text-[#0b7f76]">{lot.balances.filter(b=>b.onHand>0).map(b=>b.locationCode).join(", ")||"ไม่มีของคงเหลือ"} · Actions</span>
                      </div>
                    </button>
                  ))}
                  {!item.lots.filter((lot) => isVisibleLot(lot, lotStatus, showEmpty)).length ? <p className="rounded-md border border-dashed border-[#d5e2e3] px-3 py-5 text-center text-sm text-[#91a4a9]">ไม่มี Lot คงเหลือในเงื่อนไขนี้</p> : null}
                </div>
              </div>
            ) : null}
          </div>
        )
      })}
      {!items.length ? <p className="px-4 py-14 text-center text-sm text-[#91a4a9]">ไม่พบรายการ</p> : null}
    </div>
  )
}

function StockDetail({ lotStatus, showEmpty,onShowEmpty, actor, item, locationFilter, refreshKey, locations, onHistorySaved, onHistoryError, onLotAction, onEditLot }: { lotStatus: string; showEmpty:boolean;onShowEmpty:(value:boolean)=>void; actor: BmActor; item: StockItem | null; locationFilter: string; refreshKey: StockWorkspace; locations: StockWorkspace['locations']; onHistorySaved: (stock: StockWorkspace) => void; onHistoryError: (text:string) => void; onLotAction: (value: { item: StockItem; lot: StockLot }) => void; onEditLot: (value: { item: StockItem; lot: StockLot }) => void }) {
  const [tab, setTab] = useState<'lots' | 'movements' | 'info'>('lots')
  if (!item) return <div className="flex min-h-[520px] items-center justify-center p-8 text-center"><div><PackageSearch className="mx-auto size-10 text-[#b6c6c9]" /><p className="mt-3 text-sm text-[#82979d]">ยังไม่มีสินค้า / No items</p></div></div>
  const visibleLots=sortLotsFefo(item.lots.filter(lot=>isVisibleLot(lot, lotStatus, showEmpty)))
  return <div className="min-w-0 bg-[#fcfefe]">
    <div className="border-b border-[#e0e9ea] bg-[linear-gradient(115deg,#fafdfe,#eaf8f5)] px-5 py-5">
      <p className="mono text-[11px] font-bold tracking-[0.14em] text-[#0b7f76] uppercase">{item.itemCode}</p>
      <div className="flex items-start justify-between gap-2"><h2 className="mt-1 text-xl font-bold text-[#173d50]">{item.name}</h2><ItemStatus item={item}/></div>
      <p className="mt-1 text-xs text-[#789097]">{item.categoryName} · {item.unit} · {locationFilter==="all"?"ทุก Location":locations.find(l=>l.id===locationFilter)?.code}</p>
      <div className="mt-4 grid grid-cols-3 gap-2">
        <MiniStat label="On hand" value={`${formatQuantity(item.totalOnHand)} ${item.unit}`} />
        <MiniStat label="Usable" value={`${formatQuantity(item.usableOnHand)} ${item.unit}`} accent={item.isLowStock} />
        <MiniStat label="Minimum (ทั้งคลัง)" value={`${formatQuantity(item.minimumStock)} ${item.unit}`} />
      </div>
    </div>
    <div className="flex gap-1 border-b border-[#e0e9ea] px-4 pt-3" role="tablist" aria-label="รายละเอียดสินค้า">
      {([['lots', 'Lots & balances'], ['movements', 'Movement ledger'], ['info', 'Item info']] as const).map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={`border-b-2 px-3 py-2 text-sm font-bold transition ${tab === key ? 'border-[#0b7f76] text-[#0b7f76]' : 'border-transparent text-[#789097] hover:text-[#315763]'}`}>{label}</button>)}
    </div>
    {tab === 'lots' ? <section className="px-4 py-4">
      <div className="flex items-center justify-between"><h3 className="font-bold text-[#173d50]">Lots / Location balances</h3><PackageCheck className="size-5 text-[#0b7f76]" /></div>
      <EmptyLotToggle item={item} lotStatus={lotStatus} showEmpty={showEmpty} onChange={onShowEmpty}/>
      <div className="mt-2 hidden overflow-x-auto xl:block"><table className="w-full text-left text-xs">
        <thead className="bg-[#f2f7f7] text-[#55727c]"><tr><th className="p-2">Lot / สถานะ</th><th className="p-2">หมดอายุ</th><th className="p-2">Location</th><th className="p-2 text-right">คงเหลือ</th><th className="p-2"/></tr></thead>
        <tbody className="divide-y divide-[#e1eaeb]">{visibleLots.map(lot=><tr key={lot.id}><td className="p-2"><p className="mono font-bold text-[#173d50]">{lot.lotNumber}</p>{lot.totalOnHand<=0?<span className="text-[#789097]">หมดแล้ว</span>:<ExpiryBadge state={lot.expiryState}/>}</td><td className="p-2 whitespace-nowrap">{formatDate(lot.expiryDate)}{lot.expiryDate?<p className="text-[10px] text-[#789097]">{daysUntil(lot.expiryDate)<0?'หมดอายุแล้ว':`อีก ${daysUntil(lot.expiryDate)} วัน`}</p>:null}</td><td className="p-2">{lot.balances.filter(b=>b.onHand>0).map(b=><p key={b.locationId}>{b.locationCode} · {formatQuantity(b.onHand)}</p>)}</td><td className="mono p-2 text-right font-bold">{formatQuantity(lot.totalOnHand)} {item.unit}</td><td className="p-2"><Button variant="ghost" className="px-2" onClick={()=>onLotAction({item,lot})}>Actions</Button></td></tr>)}</tbody></table></div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:hidden">
        {visibleLots.map(lot=><LotCard key={lot.id} actor={actor} lot={lot} item={item} locations={locations} onLotAction={()=>onLotAction({item,lot})} onEditLot={()=>onEditLot({item,lot})}/>)}
      </div>
      {!visibleLots.length?<p className="rounded-md border border-dashed border-[#d5e2e3] px-3 py-7 text-center text-sm text-[#91a4a9]">ไม่มี Lot คงเหลือในเงื่อนไขนี้ · เปิดดู Lot ที่หมดแล้วได้</p>:null}
    </section> : null}
    {tab === 'movements' ? <section>
      <div className="flex items-center gap-2 border-b border-[#edf2f2] px-4 py-3"><History className="size-4 text-[#0b7f76]" /><h3 className="font-bold text-[#173d50]">Movement ledger</h3></div>
      <StockHistoryPanel key={item.id + ':' + locationFilter} actor={actor} itemId={item.id} unit={item.unit} locationId={locationFilter} refreshKey={refreshKey} onSaved={onHistorySaved} onError={onHistoryError}/>
    </section> : null}
    {tab === 'info' ? <section className="grid gap-3 p-4 sm:grid-cols-2">
      <InfoLine label="Category" value={item.categoryName} /><InfoLine label="Supplier" value={item.supplier ?? '-'} /><InfoLine label="Catalog no." value={item.catalogNo ?? '-'} /><InfoLine label="Manufacturer" value={item.manufacturer ?? '-'} /><InfoLine label="Storage" value={item.storageCondition ?? '-'} /><InfoLine label="Tracking" value={`${item.trackLot ? 'Lot' : 'No lot'} · ${item.trackExpiry ? 'Expiry' : 'No expiry'}`} /><InfoLine label="Expiry warning" value={`${item.expiryWarningDays} วัน`} />
    </section> : null}
  </div>
}

function MobileItemDetailDrawer({ lotStatus, showEmpty,onShowEmpty, actor, item, locationFilter, refreshKey, locations, onHistorySaved, onHistoryError, onLotAction, onEditLot, onClose }: { lotStatus: string; showEmpty:boolean;onShowEmpty:(value:boolean)=>void; actor: BmActor; item: StockItem; locationFilter: string; refreshKey: StockWorkspace; locations: StockWorkspace['locations']; onHistorySaved: (stock: StockWorkspace) => void; onHistoryError: (text:string) => void; onLotAction: (value: { item: StockItem; lot: StockLot }) => void; onEditLot: (value: { item: StockItem; lot: StockLot }) => void; onClose: () => void }) {
  return <div className="fixed inset-0 z-50 bg-[#08242b]/45 p-2 xl:hidden" onClick={onClose}><div className="mx-auto flex h-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#cadcda] bg-white shadow-2xl" onClick={(event) => event.stopPropagation()}><div className="flex items-center justify-between border-b border-[#e0e9ea] bg-[#f7fcfb] px-4 py-3"><div><p className="text-[10px] font-bold tracking-[0.14em] text-[#0b7f76] uppercase">Item detail</p><p className="mono mt-0.5 text-xs font-bold text-[#315763]">{item.itemCode}</p></div><button type="button" onClick={onClose} className="flex size-10 items-center justify-center rounded-lg text-[#58747d] hover:bg-[#eaf5f3]" aria-label="ปิดรายละเอียด"><X className="size-5" /></button></div><div className="min-h-0 flex-1 overflow-y-auto"><StockDetail lotStatus={lotStatus} showEmpty={showEmpty} onShowEmpty={onShowEmpty} actor={actor} item={item} locationFilter={locationFilter} refreshKey={refreshKey} locations={locations} onHistorySaved={onHistorySaved} onHistoryError={onHistoryError} onLotAction={onLotAction} onEditLot={onEditLot} /></div></div></div>
}

function EmptyLotToggle({item,lotStatus,showEmpty,onChange}:{item:StockItem;lotStatus:string;showEmpty:boolean;onChange:(value:boolean)=>void}){
  const count=item.lots.filter(l=>l.totalOnHand<=0).length
  if(!count||lotStatus==='expired'||lotStatus==='expiring')return null
  return <label className="my-2 flex items-center gap-2 text-xs text-[#55727c]"><input type="checkbox" checked={showEmpty} onChange={e=>onChange(e.target.checked)}/> แสดง Lot ที่หมดแล้ว ({count})</label>
}
function InfoLine({ label, value }: { label: string; value: string }) {
  return <div className="rounded-lg border border-[#e1ebeb] bg-white px-3 py-3"><p className="text-[10px] font-bold tracking-[0.12em] text-[#8ba0a5] uppercase">{label}</p><p className="mt-1 text-sm font-semibold text-[#315763]">{value}</p></div>
}

function LotCard({ actor, lot, item, locations, onLotAction, onEditLot }: { actor: BmActor; lot: StockLot; item: StockItem; locations: StockWorkspace['locations']; onLotAction: () => void; onEditLot: () => void }) {
  const color = lot.expiryState === 'expired' ? 'border-[#efc7cc] bg-[#fff8f8]' : lot.expiryState === 'expiring' ? 'border-[#eed4a6] bg-[#fffdf7]' : 'border-[#d8e6e6] bg-white'
  return <div className={`rounded-md border p-3 ${color}`}>
    <div className="flex items-start justify-between gap-2"><div><p className="mono text-xs font-bold text-[#315763]">{lot.lotNumber}</p><p className="mt-1 text-[11px] text-[#8b9da2]">EXP {formatDate(lot.expiryDate)}</p></div><ExpiryBadge state={lot.expiryState} /></div>
    <p className="mono mt-3 text-lg font-bold text-[#173d50]">{formatQuantity(lot.totalOnHand)} <span className="text-[11px] font-semibold text-[#789097]">{item.unit}</span></p>
    <div className="mt-2 space-y-1">{lot.balances.map((balance) => <p key={balance.locationId} className="flex justify-between gap-2 text-[11px] text-[#6f868b]"><span className="min-w-0 truncate">{balance.locationCode} · {balance.locationName}</span><span className="mono shrink-0">{formatQuantity(balance.onHand)}</span></p>)}</div>
    <div className="mt-2 flex flex-wrap gap-1">
      <Button variant="ghost" className="px-2 py-1 text-xs" onClick={onLotAction}><MoveRight className="size-3" /> Actions</Button>
      {actor.role === 'Admin' ? <Button variant="ghost" className="px-2 py-1 text-xs" onClick={onEditLot}><Pencil className="size-3" /> Edit Lot</Button> : null}
      <Button disabled={lot.expiryState === 'expired'||lot.totalOnHand<=0} variant="ghost" className="px-2 py-1 text-xs" onClick={()=>{const id=initialLotActionLocation(lot,locations);if(!id){onLotAction();return}printLotLabel(lot,item,locations.find(l=>l.id===id))}}><Printer className="size-3" /> Label</Button>
    </div>
  </div>
}

function LotActionSheet({ actor, item, lot, locations, onEdit, onDiscard, onClose }: { actor: BmActor; item: StockItem; lot: StockLot; locations: StockWorkspace['locations']; onEdit: () => void; onDiscard: () => void; onClose: () => void }) {
  const choices=lotActionLocations(lot,locations)
  const [firstLocationId,setFirstLocationId]=useState(()=>initialLotActionLocation(lot,locations))
  const firstLocation = locations.find((location) => location.id === firstLocationId)
  const canIssue=Boolean(firstLocationId&&lot.totalOnHand>0&&lot.expiryState!=='expired')
  const issueHref = `/movements?mode=issue&lotId=${lot.id}${firstLocationId ? `&locationId=${firstLocationId}` : ''}`
  const moveHref = `/movements?mode=move&lotId=${lot.id}${firstLocationId ? `&locationId=${firstLocationId}` : ''}`
  useEffect(() => {
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#08242b]/35 p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:items-center sm:pb-3" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="stock-lot-actions-title" className="max-h-[90dvh] w-full overflow-y-auto rounded-lg border border-[#d6e2e3] bg-white shadow-[0_-18px_40px_rgba(20,64,72,0.18)] sm:max-w-md sm:rounded-xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-[#e0e9ea] px-4 py-3">
          <div className="min-w-0">
            <p className="mono text-xs font-bold text-[#0b7f76]">{item.itemCode}</p>
            <h2 id="stock-lot-actions-title" className="mt-0.5 truncate font-bold text-[#173d50]">Actions · {lot.lotNumber}</h2>
            <p className="mt-0.5 text-xs text-[#789097]">EXP {formatDate(lot.expiryDate)} · {formatQuantity(lot.totalOnHand)} {item.unit}</p>
          </div>
          <button type="button" onClick={onClose} className="flex size-9 shrink-0 items-center justify-center rounded-md text-[#789097] hover:bg-[#eef5f4]"><X className="size-5" /></button>
        </div>
        <div className="grid gap-2 p-3">
          {choices.length>1?<Field label="เลือก Location ก่อนทำรายการ"><Select value={firstLocationId} onChange={e=>setFirstLocationId(e.target.value)}><option value="">เลือกจุดจัดเก็บ</option>{choices.map(b=><option key={b.locationId} value={b.locationId}>{b.locationCode} · {b.locationName} · {formatQuantity(b.onHand)} {item.unit}</option>)}</Select></Field>:choices.length===1?<p className="text-xs text-[#55727c]">Location: {choices[0].locationCode} · {formatQuantity(choices[0].onHand)} {item.unit}</p>:<p className="text-xs text-[#789097]">Lot นี้ไม่มีของพร้อมเบิกในจุดจัดเก็บที่เปิดใช้งาน</p>}
          {lot.expiryState === 'expired' && lot.totalOnHand > 0 ? <Button variant="danger" className="h-12 w-full" onClick={onDiscard}><Trash2 className="size-4" /> ตัดทิ้ง (หมดอายุ) ทั้ง lot</Button> : null}
          {actor.role === 'Admin' ? <Button variant="secondary" className="h-12 w-full" onClick={onEdit}><Pencil className="size-4" /> แก้ไข Lot / Expiry ทั้งระบบ</Button> : null}
          <Button disabled={!canIssue} className="h-12 w-full" onClick={() => { window.location.href = issueHref }}><ArrowUpFromLine className="size-4" /> ตัด stock / Issue</Button>
          <Button disabled={!canIssue} variant="secondary" className="h-12 w-full" onClick={() => { window.location.href = moveHref }}><MoveRight className="size-4" /> ย้ายที่ / Move</Button>
          <Button disabled={lot.expiryState === 'expired'||(choices.length>1&&!firstLocationId)} variant="secondary" className="h-12 w-full" onClick={() => { window.location.href = `/movements?mode=receive&itemId=${item.id}&lotId=${lot.id}${firstLocationId?`&locationId=${firstLocationId}`:""}` }}><ArrowDownToLine className="size-4" /> รับเข้าตรง Lot เดิม</Button>
          <Button disabled={!canIssue} variant="ghost" className="h-11 w-full" onClick={() => printLotLabel(lot, item, firstLocation)}><Printer className="size-4" /> Print label</Button>
        </div>
      </div>
    </div>
  )
}

function LotEditDialog({ item, lot, onClose, onSaved, onError }: { item: StockItem; lot: StockLot; onClose: () => void; onSaved: (stock: StockWorkspace) => void; onError: (text: string) => void }) {
  const [lotNumber, setLotNumber] = useState(lot.lotNumber)
  const [expiryDate, setExpiryDate] = useState(lot.expiryDate ?? '')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (busy || !lotNumber.trim() || (item.trackExpiry && !expiryDate) || !reason.trim()) return
    if (!window.confirm(`ยืนยันแก้ไข Lot ${lot.lotNumber} ให้เป็น ${lotNumber.trim()} และปรับข้อมูลที่อ้างอิงทั้งระบบหรือไม่?`)) return
    setBusy(true)
    try {
      const result = await api<{ stock: StockWorkspace }>(`/api/stock/lots/${lot.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          lotNumber: lotNumber.trim(),
          expiryDate: item.trackExpiry ? expiryDate || null : null,
          reason: reason.trim(),
        }),
      })
      onSaved(result.stock)
    } catch (error) {
      onError(error instanceof Error ? error.message : 'แก้ไข Lot ไม่สำเร็จ')
    } finally {
      setBusy(false)
    }
  }

  return <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#08242b]/45 p-3" onClick={onClose}>
    <form className="w-full max-w-lg rounded-xl border border-[#cadcda] bg-white p-5 shadow-2xl" onClick={(event) => event.stopPropagation()} onSubmit={save}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold tracking-[0.14em] text-[#0b7f76] uppercase">Global lot correction</p>
          <h2 className="mt-1 text-lg font-bold text-[#173d50]">แก้ไข Lot และวันหมดอายุ</h2>
          <p className="mt-1 text-xs text-[#789097]">{item.itemCode} · ยอดคงเหลือ {formatQuantity(lot.totalOnHand)} {item.unit}</p>
        </div>
        <button type="button" onClick={onClose} className="flex size-9 items-center justify-center rounded-md text-[#789097] hover:bg-[#eef5f4]" aria-label="ปิด"><X className="size-5" /></button>
      </div>
      <div className="mt-4 space-y-3">
        <Notice tone="warning">การบันทึกจะเปลี่ยนข้อมูลต้นทางของ Lot เดิม ทำให้ประวัติรับ-จ่าย ยอดคงเหลือ FEFO การสแกน และรายงานที่อ้างอิง Lot นี้แสดงค่าใหม่ โดยไม่ลบรายการเดิม</Notice>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="ชื่อ Lot ใหม่"><Input required maxLength={120} value={lotNumber} onChange={(event) => setLotNumber(event.target.value)} /></Field>
          <Field label="วันหมดอายุใหม่"><Input required={item.trackExpiry} disabled={!item.trackExpiry} type="date" value={item.trackExpiry ? expiryDate : ''} onChange={(event) => setExpiryDate(event.target.value)} /></Field>
        </div>
        <Field label="เหตุผลการแก้ไข"><Input required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="เช่น แก้ตามฉลากสินค้าจริง" /></Field>
      </div>
      <div className="mt-5 flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>ยกเลิก</Button><Button type="submit" disabled={busy}>{busy ? 'กำลังบันทึก…' : 'บันทึกการแก้ไขทั้งระบบ'}</Button></div>
    </form>
  </div>
}

function ItemStatus({ item }: { item: StockItem }) {
  if(item.usableOnHand<=0)return <span className="rounded bg-[#fff1f2] px-2 py-1 text-[10px] font-bold text-[#b33b46]">OUT</span>
  if (item.lots.some((lot) => lot.totalOnHand > 0 && lot.expiryState === 'expired')) return <span className="rounded bg-[#fff1f2] px-2 py-1 text-[10px] font-bold text-[#b33b46]">EXPIRED</span>
  if (item.isLowStock) return <span className="rounded bg-[#fff1f2] px-2 py-1 text-[10px] font-bold text-[#b33b46]">LOW</span>
  if (item.lots.some((lot) => lot.totalOnHand > 0 && lot.expiryState === 'expiring')) return <span className="rounded bg-[#fff8e8] px-2 py-1 text-[10px] font-bold text-[#a76511]">EXPIRING</span>
  return <span className="rounded bg-[#eef8f5] px-2 py-1 text-[10px] font-bold text-[#0b7f76]">OK</span>
}

function ExpiryBadge({ state }: { state: StockLot['expiryState'] }) {
  const text = state === 'expired' ? 'Expired' : state === 'expiring' ? 'Expiring' : state === 'none' ? 'No expiry' : 'OK'
  return <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${state === 'expired' ? 'bg-[#fff1f2] text-[#b33b46]' : state === 'expiring' ? 'bg-[#fff8e8] text-[#a76511]' : 'bg-[#eef8f5] text-[#0b7f76]'}`}>{text}</span>
}

function MiniStat({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return <div className="rounded-md border border-[#dbe7e8] bg-white/80 px-3 py-2"><p className="text-[9px] font-bold tracking-[0.1em] text-[#91a3a7] uppercase">{label}</p><p className={`mono mt-1 text-xs font-bold ${accent ? 'text-[#be3d49]' : 'text-[#41616b]'}`}>{value}</p></div>
}
