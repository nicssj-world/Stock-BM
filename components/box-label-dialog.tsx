'use client'
import { useEffect, useRef, useState } from 'react'
import { Printer, X } from 'lucide-react'
import { BOX_LABEL_MAX, isBoxLabelTotal, isBoxLabelDate, formatBoxLabelDate } from '@/lib/bm/box-label'
import { todayBangkok } from '@/lib/bm/rules'
import { Button, Field, Input, Notice } from '@/components/ui'

export function BoxLabelDialog({ onClose }: { onClose: () => void }) {
  const [input, setInput] = useState('')
  const [receivedDate,setReceivedDate]=useState(todayBangkok)
  const [loaded, setLoaded] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const frame = useRef<HTMLIFrameElement>(null)
  const total = /^\d+$/.test(input) ? Number(input) : NaN
  const today = todayBangkok()
  const validTotal = isBoxLabelTotal(total)
  const validDate = isBoxLabelDate(receivedDate) && receivedDate <= today
  const valid = validTotal && validDate
  const previewKey = total+':'+receivedDate
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  function previewLoaded() {
    try {
      const metadata=frame.current?.contentDocument?.documentElement.dataset
      if (metadata?.boxLabelTotal === String(total) && metadata.boxLabelDate === receivedDate) {
        setLoaded(previewKey); setError('')
      } else {
        setLoaded(null); setError('โหลดตัวอย่างฉลากไม่สำเร็จ กรุณาลองใหม่')
      }
    } catch {
      setLoaded(null); setError('ไม่สามารถเปิดตัวอย่างฉลากได้')
    }
  }
  function print() {
    if (!valid || loaded !== previewKey) return
    const target = frame.current?.contentWindow
    if (!target) return
    try { target.focus(); target.print() } catch { setError('ไม่สามารถเปิดหน้าต่างพิมพ์ได้ กรุณาลองใหม่') }
  }
  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#08242b]/15 p-3" onClick={onClose}>
    <div role="dialog" aria-modal="true" aria-labelledby="box-label-title" className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-y-auto rounded-xl border border-[#cadcda] bg-white shadow-[0_8px_24px_rgba(20,64,72,0.12)]" onClick={e=>e.stopPropagation()}>
      <header className="flex items-center justify-between gap-2 border-b border-[#e0e9ea] px-4 py-3">
        <h2 id="box-label-title" className="flex items-center gap-2 font-bold text-[#173d50]"><Printer className="size-5 text-[#0b7f76]"/> พิมพ์ฉลากกล่อง</h2>
        <button type="button" aria-label="ปิด" onClick={onClose} className="flex size-9 items-center justify-center rounded-md text-[#789097] hover:bg-[#eef5f4]"><X className="size-5"/></button>
      </header>
      <form className="space-y-3 p-4" onSubmit={e=>{e.preventDefault();print()}}>
        <Field label="จำนวนทั้งหมด (กล่อง)">
          <Input autoFocus type="number" inputMode="numeric" min={1} max={BOX_LABEL_MAX} step={1} value={input} onChange={e=>{setInput(e.target.value);setLoaded(null);setError('')}}/>
        </Field>
        <div className="min-w-0">
          <label htmlFor="box-label-received-date" className="mb-1 block text-xs font-semibold text-[#58747d]">วันที่รับ</label>
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-stretch gap-2">
            <Input id="box-label-received-date" type="date" lang="th-TH" className="h-11 min-w-0 max-w-full" min="1000-01-01" max={today} required aria-describedby="box-label-date-display" value={receivedDate} onChange={e=>{setReceivedDate(e.target.value);setLoaded(null);setError('')}}/>
            <Button type="button" variant="secondary" className="h-11 min-w-[76px] shrink-0 whitespace-nowrap px-3" onClick={()=>{const next=todayBangkok();if(next!==receivedDate){setReceivedDate(next);setLoaded(null);setError('')}}}>วันนี้</Button>
          </div>
          <p id="box-label-date-display" className="mt-1.5 text-xs text-[#55727c]" aria-live="polite">{validDate?<>วันที่บนฉลาก (พ.ศ.): <strong className="whitespace-nowrap text-[#173d50]">{formatBoxLabelDate(receivedDate)}</strong></>:'เลือกวันที่รับที่ถูกต้องและไม่เกินวันนี้'}</p>
        </div>
        {valid ? <iframe key={previewKey+':'+retry} ref={frame} title="ตัวอย่างฉลากกล่อง" src={'/api/stock/box-labels?'+new URLSearchParams({total:String(total),receivedDate})} onLoad={previewLoaded} className="h-64 w-full rounded border border-[#d6e2e3] bg-white"/> : !validTotal ? <p className="text-xs text-[#789097]" role={input?'alert':undefined}>กรอกจำนวนทั้งหมด 1–{BOX_LABEL_MAX} กล่อง</p> : null}
        {valid && !error && loaded!==previewKey ? <p role="status" className="text-xs text-[#789097]">กำลังโหลดตัวอย่าง…</p>:null}
        {error?<><Notice tone="danger">{error}</Notice><Button type="button" variant="secondary" onClick={()=>{setError('');setLoaded(null);setRetry(v=>v+1)}}>ลองใหม่</Button></>:null}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e0e9ea] pt-3">
          <span className="text-xs text-[#55727c]" aria-live="polite">{valid?`${total} ฉลาก · ${Math.ceil(total/2)} ดวง (50 × 20 มม.)`:''}</span>
          <div className="flex gap-2"><Button type="button" variant="ghost" onClick={onClose}>ปิด</Button><Button type="submit" disabled={!valid||loaded!==previewKey}><Printer className="size-4"/> พิมพ์</Button></div>
        </div>
      </form>
    </div>
  </div>
}
