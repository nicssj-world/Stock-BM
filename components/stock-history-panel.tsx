'use client'
import { useEffect, useState } from 'react'
import { Download, RotateCcw, Search, SlidersHorizontal } from 'lucide-react'
import type { BmActor, StockTransaction, StockWorkspace } from '@/lib/bm/types'
import { formatDateTime, formatQuantity } from '@/lib/bm/rules'
import { api, Button, Card, Field, Input, Loading, Notice, Select } from '@/components/ui'
import { Pagination } from '@/components/pagination'

export function StockHistoryPanel({actor,itemId,locationId,refreshKey,onSaved,onError,items,unit}:{
  actor?:BmActor;itemId?:string;locationId?:string;refreshKey?:StockWorkspace;
  onSaved:(stock:StockWorkspace)=>void;onError:(text:string)=>void;items?:StockWorkspace['items'];unit?:string
}){
  const [q,setQ]=useState(''),[type,setType]=useState('all'),[from,setFrom]=useState(''),[to,setTo]=useState('')
  const [selectedItem,setSelectedItem]=useState('all'),[page,setPage]=useState(1),[retry,setRetry]=useState(0)
  const [response,setResponse]=useState<{query:string;total:number;transactions:StockTransaction[]}|null>(null)
  const [error,setError]=useState(''),[busy,setBusy]=useState(false)
  const [filtersOpen,setFiltersOpen]=useState(false)
  const filterCount=Number(type!=='all')+Number(Boolean(from))+Number(Boolean(to))+Number(selectedItem!=='all')
  const effectiveItem=itemId ?? (selectedItem==='all'?undefined:selectedItem)
  const pageSize=itemId?15:20
  const params=new URLSearchParams({page:String(page),pageSize:String(pageSize)})
  if(effectiveItem)params.set('itemId',effectiveItem)
  if(locationId && locationId!=='all')params.set('locationId',locationId)
  if(q.trim())params.set('q',q.trim())
  if(type!=='all')params.set('type',type)
  if(from)params.set('from',from)
  if(to)params.set('to',to)
  const query=params.toString()
  const invalid=Boolean(from&&to&&from>to)
  const result=response?.query===query?response:null
  useEffect(()=>{
    if(invalid)return
    let active=true
    const timer=window.setTimeout(()=>{
      setResponse(null);setError('')
      api<{total:number;transactions:StockTransaction[]}>(`/api/stock/history?${query}`)
        .then(data=>{if(active)setResponse({query,...data})})
        .catch(e=>{if(active)setError(e instanceof Error?e.message:'โหลดประวัติไม่สำเร็จ')})
    },180)
    return()=>{active=false;window.clearTimeout(timer)}
  },[query,refreshKey,retry,invalid])
  async function reverse(tx:StockTransaction){
    if(busy||!tx.canReverse)return
    if(!window.confirm(`Reverse ทั้ง Transaction จำนวน ${tx.totalLineCount??tx.lines.length} รายการ?\nยอดทุก Lot/Location ในรายการนี้จะถูกย้อนกลับ`))return
    const reason=window.prompt('ระบุเหตุผลการ Reverse')
    if(!reason?.trim())return
    setBusy(true)
    try{
      const result=await api<{stock:StockWorkspace}>(`/api/stock/transactions/${tx.id}/reverse`,{method:'POST',body:JSON.stringify({reason,itemId:effectiveItem,locationId:locationId==='all'?undefined:locationId})})
      onSaved(result.stock);setRetry(n=>n+1)
    }catch(e){onError(e instanceof Error?e.message:'Reverse ไม่สำเร็จ')}finally{setBusy(false)}
  }
  const pageCount=Math.max(1,Math.ceil((result?.total??0)/pageSize))
  const balanceUnit=unit??items?.find(i=>i.id===effectiveItem)?.unit??''
  return <div className="space-y-3">
    <div className="space-y-2 border-b border-[#e0e9ea] p-3">
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1"><Search className="absolute left-3 top-3 size-4 text-[#8ca1a5]"/><Input aria-label="ค้นประวัติ" className="pl-9" value={q} maxLength={200} placeholder="ค้น Lot, สินค้า, reference" onChange={e=>{setQ(e.target.value);setPage(1)}}/></div>
        <Button variant="secondary" aria-expanded={filtersOpen} onClick={()=>setFiltersOpen(v=>!v)}><SlidersHorizontal className="size-4"/> Filter{filterCount? ` (${filterCount})`:''}</Button>
        <Button aria-label="Export CSV ตามตัวกรอง" title="Export CSV ตามตัวกรอง" disabled={invalid} variant="ghost" onClick={()=>{window.location.href='/api/stock/export?report=movements&'+query}}><Download className="size-4"/></Button>
      </div>
      {filtersOpen?<div className="grid gap-2 rounded-lg bg-[#f7fbfa] p-2 sm:grid-cols-2">
        {!itemId&&items?<Field label="สินค้า"><Select value={selectedItem} onChange={e=>{setSelectedItem(e.target.value);setPage(1)}}><option value="all">ทุกสินค้า</option>{items.map(i=><option key={i.id} value={i.id}>{i.itemCode} · {i.name}</option>)}</Select></Field>:null}
        <Field label="ประเภท"><Select value={type} onChange={e=>{setType(e.target.value);setPage(1)}}><option value="all">ทุกประเภท</option>{['receive','issue','move','adjustment','reversal'].map(t=><option key={t} value={t}>{t}</option>)}</Select></Field>
        <Field label="ตั้งแต่วันที่ (เวลาไทย)"><Input type="date" value={from} onChange={e=>{setFrom(e.target.value);setPage(1)}}/></Field>
        <Field label="ถึงวันที่ (เวลาไทย)"><Input type="date" value={to} onChange={e=>{setTo(e.target.value);setPage(1)}}/></Field>
      </div>:null}
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-[#789097]">{result?.total??'—'} Transactions{filterCount?' · กำลังกรอง':''}</p>{filterCount||q?<button type="button" className="text-xs font-semibold text-[#0b7f76]" onClick={()=>{setQ('');setType('all');setFrom('');setTo('');setSelectedItem('all');setPage(1)}}>ล้างตัวกรอง</button>:null}</div>
    </div>
    {invalid?<Notice tone="warning">วันที่เริ่มต้นต้องไม่เกินวันที่สิ้นสุด</Notice>:error?<div className="p-3"><Notice tone="danger">{error}</Notice><Button variant="secondary" onClick={()=>setRetry(n=>n+1)}>ลองใหม่</Button></div>:!result?<div className="p-4"><Loading/></div>:<Card className="overflow-hidden">
      {!result.transactions.length?<p className="p-8 text-center text-sm text-[#789097]">ไม่มีรายการ</p>:result.transactions.map(tx=><article key={tx.id} className="border-b border-[#edf2f2] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-bold uppercase text-[#315763]">{tx.transactionType} · {tx.lines.length} รายการ{tx.totalLineCount&&tx.totalLineCount>tx.lines.length?` / ${tx.totalLineCount} ทั้งชุด`:''} {tx.reversedByTransactionId?' · REVERSED':''}</p><p className="text-[11px] text-[#789097]">{formatDateTime(tx.createdAt)} · {tx.createdByName??'-'}</p></div>
          {actor?.role==='Admin'&&tx.canReverse?<Button disabled={busy} variant="ghost" onClick={()=>void reverse(tx)}><RotateCcw className="size-3"/> Reverse ทั้งชุด</Button>:actor?.role==='Admin'&&!tx.reversedByTransactionId&&!tx.sourceTransactionId&&tx.transactionType!=='reversal'?<p className="text-[11px] text-[#789097]">{(tx.totalLineCount??0)>tx.lines.length?'Reverse จากหน้าประวัติทั้งชุด':'ตรวจสอบเอกสารต้นทางก่อน Reverse'}</p>:null}
        </div>
        <div className="mt-2 divide-y divide-[#edf2f2] rounded border border-[#e1eaeb]">{tx.lines.map((l,index)=><div key={index} className={`grid grid-cols-[minmax(0,1fr)_auto] gap-2 px-2 py-2 ${q.trim()&&`${l.itemCode} ${l.itemName} ${l.lotNumber}`.toLowerCase().includes(q.trim().toLowerCase())?'bg-[#e6f5f2]':''}`}><div><p className="text-xs font-semibold text-[#315763]">{itemId?`Lot ${l.lotNumber}`:`${l.itemCode} · ${l.itemName}`}</p><p className="text-xs text-[#789097]">{itemId?l.locationCode:`Lot ${l.lotNumber} · ${l.locationCode}`}</p></div><span className={`mono text-base font-bold ${l.quantity>0?'text-[#0b7f76]':'text-[#be3d49]'}`}>{l.quantity>0?'+':''}{formatQuantity(l.quantity)} {l.unit}</span></div>)}</div>
        {effectiveItem&&tx.balanceAfter!=null?<p className="mt-2 text-right text-xs font-bold text-[#315763]">คงเหลือหลังรายการ: {formatQuantity(tx.balanceAfter)} {balanceUnit}</p>:null}
        {tx.purpose||tx.reference||tx.note?<p className="mt-2 text-xs text-[#789097]">{[tx.purpose,tx.reference,tx.note].filter(Boolean).join(' · ')}</p>:null}
      </article>)}
      {result.total>pageSize?<Pagination page={page} pageCount={pageCount} start={(page-1)*pageSize} end={Math.min(page*pageSize,result.total)} total={result.total} onChange={setPage}/>:null}
    </Card>}
  </div>
}
