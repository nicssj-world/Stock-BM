import { beforeEach, describe, expect, it, vi } from 'vitest'
const calls=vi.hoisted(()=>({auth:vi.fn()}))
vi.mock('@/lib/server/auth',()=>({requireStockOperator:calls.auth}))
import { buildBoxLabelsHtml, isBoxLabelTotal } from './box-label'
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
