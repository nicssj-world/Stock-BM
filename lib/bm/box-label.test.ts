import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
const calls=vi.hoisted(()=>({auth:vi.fn()}))
vi.mock('@/lib/server/auth',()=>({requireStockOperator:calls.auth}))
import { buildBoxLabelsHtml, isBoxLabelTotal, isBoxLabelDate, formatBoxLabelDate } from './box-label'
import { GET } from '@/app/api/stock/box-labels/route'
import { HttpError } from '@/lib/server/errors'
const halves=(html:string)=>[...html.matchAll(/<div class="half[^"]*">(.*?)<\/div><!--\/half-->/g)].map(m=>m[1].replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim())
const stickers=(html:string)=>html.split('<div class="sticker">').length-1
const get=(q:string)=>GET(new Request('https://example.com/api/stock/box-labels'+q))
describe('NIPT-compatible box labels',()=>{
  it('prints 1/N labels with BE received date and 50 x 20 mm size',()=>{
    const html=buildBoxLabelsHtml(6,'2026-12-14')
    expect(stickers(html)).toBe(3)
    expect(halves(html)).toEqual([1,2,3,4,5,6].map(n=>n+'/6 วันที่รับ: 14/12/2569'))
    expect(html).toContain('size: 50mm 20mm')
    expect(html).toContain('width: 25mm; height: 20mm')
  })
  it('leaves odd final half blank',()=>{
    const html=buildBoxLabelsHtml(5,'2026-12-14')
    expect(stickers(html)).toBe(3)
    expect(halves(html).slice(-2)).toEqual(['5/5 วันที่รับ: 14/12/2569',''])
    expect(halves(buildBoxLabelsHtml(1,'2026-12-14'))).toEqual(['1/1 วันที่รับ: 14/12/2569',''])
  })
  it('supports 200 labels with smaller font and rejects invalid totals',()=>{
    const html=buildBoxLabelsHtml(200,'2026-12-14')
    expect(stickers(html)).toBe(100)
    expect(halves(html)[199]).toBe('200/200 วันที่รับ: 14/12/2569')
    expect(html).toContain('font-size: 14pt')
    for(const n of [0,-1,201,1.5,NaN,Infinity]){
      expect(isBoxLabelTotal(n)).toBe(false)
      expect(()=>buildBoxLabelsHtml(n,'2026-12-14')).toThrow()
    }
    expect(()=>buildBoxLabelsHtml(2,'2026-02-31')).toThrow()
  })
})
describe('protected box label print document',()=>{
  beforeEach(()=>{calls.auth.mockReset();calls.auth.mockResolvedValue({role:'Staff'})})
  it('uses Bangkok date even when UTC is the previous day',async()=>{
    vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-14T18:30:00Z'))
    try{
      const r=await get('?total=2')
      expect(r.status).toBe(200)
      expect(await r.text()).toContain('15/12/2569')
      expect(r.headers.get('cache-control')).toBe('no-store')
      expect(r.headers.get('content-security-policy')).toContain("default-src 'none'")
      expect(calls.auth).toHaveBeenCalledOnce()
    }finally{vi.useRealTimers()}
  })
  it('uses the selected received date on every label and identifies the preview',async()=>{
    vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-14T06:00:00Z'))
    try{
      const r=await get('?total=3&receivedDate=2026-12-09')
      expect(r.status).toBe(200)
      const html=await r.text()
      expect(halves(html)).toEqual(['1/3 วันที่รับ: 09/12/2569','2/3 วันที่รับ: 09/12/2569','3/3 วันที่รับ: 09/12/2569',''])
      expect(html).toContain('data-box-label-date="2026-12-09"')
      expect(html).toContain('data-box-label-total="3"')
      for(const date of ['', '2026-02-31','2569-12-09','2026-12-15','invalid'])expect((await get('?total=2&receivedDate='+date)).status).toBe(422)
      expect(isBoxLabelDate('2024-02-29')).toBe(true)
      expect(isBoxLabelDate('2025-02-29')).toBe(false)
      expect(formatBoxLabelDate('2024-02-29')).toBe('29/02/2567')
    }finally{vi.useRealTimers()}
  })
  it('rejects malformed totals and non-stock roles',async()=>{
    for(const q of ['','?total=0','?total=201','?total=abc','?total=2.5'])expect((await get(q)).status).toBe(422)
    for(const role of ['Assistant','Signer','SalesRep']){
      calls.auth.mockResolvedValue({role})
      expect((await get('?total=2')).status).toBe(403)
    }
    calls.auth.mockRejectedValue(new HttpError(401,'Unauthorized'))
    expect((await get('?total=2')).status).toBe(401)
  })
})


describe('box label date field responsive layout',()=>{
  it('keeps the date input flexible and the today button on one line',()=>{
    const dialog=readFileSync(join(process.cwd(),'components/box-label-dialog.tsx'),'utf8')
    expect(dialog).toContain('grid-cols-[minmax(0,1fr)_auto]')
    expect(dialog).toContain('h-11 min-w-[76px] shrink-0 whitespace-nowrap')
    expect(dialog).toContain('htmlFor="box-label-received-date"')
    expect(dialog).toContain('aria-describedby="box-label-date-display"')
    expect(dialog).toContain('วันที่บนฉลาก (พ.ศ.)')
    expect(dialog).toContain('formatBoxLabelDate(receivedDate)')
  })
})


describe('box label popup appearance',()=>{
  it('uses a light backdrop and subtle shadow without dimming the dialog itself',()=>{
    const dialog=readFileSync(join(process.cwd(),'components/box-label-dialog.tsx'),'utf8')
    expect(dialog).toContain('bg-[#08242b]/15')
    expect(dialog).toContain('bg-white shadow-[0_8px_24px_rgba(20,64,72,0.12)]')
    expect(dialog).not.toContain('bg-[#08242b]/45')
    expect(dialog).not.toContain('shadow-2xl')
  })
})
