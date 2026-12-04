/* eslint-disable @next/next/no-img-element -- signature snapshots are inline PNG data URLs that must print as-is. */
import { formatQuantity } from '@/lib/bm/rules'
import { formatThaiDate, formatThaiDateTime } from '@/lib/bm/thai-date'
import { poStatusLabels, printableLines } from '@/lib/purchase-orders/rules'
import type { PoDocumentHeader, PoDocumentLine } from '@/lib/purchase-orders/types'

const fmt = (value: number | null) => (value === null ? '—' : formatQuantity(value))

/**
 * The saved order, from its snapshot only (never today's stock). On screen every line shows;
 * the printout leaves out zero-quantity lines, like CHEM-IMMUNO.
 */
export function PoSheet({ header, lines, printOnly = false }: { header: PoDocumentHeader; lines: PoDocumentLine[]; printOnly?: boolean }) {
  const printed = printableLines(lines)
  const numberOf = new Map(printed.map((line, index) => [line.id, index + 1]))
  const shown = printOnly ? printed : lines
  const signerName = header.signerName ?? header.createdByName
  return (
    <article className="paper grid min-w-0 gap-5 rounded-lg p-5 sm:p-8 print:rounded-none print:border-0 print:p-0 print:shadow-none">
      <header className="grid items-start gap-4 border-b border-[#e0e9ea] pb-4 sm:grid-cols-2">
        <div>
          <p className="font-bold text-[#173d50]">กลุ่มงานเทคนิคการแพทย์ โรงพยาบาลชลบุรี</p>
          <p className="text-[#4f6b75]">Molecular-CBH</p>
          <h2 className="mt-2 text-xl font-bold text-[#173d50]">ใบสั่งซื้อ</h2>
        </div>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
          <dt className="text-[#6a838c]">เลขที่ใบสั่งซื้อ:</dt><dd className="mono font-semibold">{header.poNumber}</dd>
          <dt className="text-[#6a838c]">วันที่สั่งซื้อ:</dt><dd>{formatThaiDate(header.confirmedAt)}</dd>
          {header.orderRevision > 0 ? <><dt className="text-[#6a838c]">แก้ไขล่าสุด:</dt><dd>{formatThaiDateTime(header.updatedAt)}</dd></> : null}
          <dt className="text-[#6a838c]">ผู้สั่งซื้อ:</dt><dd>{signerName}</dd>
          {header.templateName ? <><dt className="text-[#6a838c]">Template:</dt><dd>{header.templateName}</dd></> : null}
          <dt className="text-[#6a838c]">สถานะ:</dt><dd className={header.status === 'cancelled' ? 'font-semibold text-[#a83541]' : ''}>{poStatusLabels[header.status]}</dd>
        </dl>
      </header>
      <p className="text-xs text-[#6a838c]">ยอดเบิก 30 วัน: {formatThaiDateTime(header.usagePeriodStart)} ถึง {formatThaiDateTime(header.usagePeriodEnd)} · ตัวเลขทั้งหมดเป็นข้อมูล ณ เวลายืนยันสั่งซื้อ</p>
      <div className="overflow-x-auto print:overflow-visible">
        <table className="w-full min-w-[640px] border-collapse text-sm print:min-w-0">
          <thead>
            <tr className="border-b-2 border-[#cddcdf] text-xs text-[#4f6b75]">
              <th scope="col" className="w-12 px-2 py-2 text-center">ลำดับ</th>
              <th scope="col" className="px-2 py-2 text-left">รายการ</th>
              <th scope="col" className="px-2 py-2 text-right">ยอดเบิก 30 วัน</th>
              <th scope="col" className="px-2 py-2 text-right">ยอดคงเหลือ</th>
              <th scope="col" className="px-2 py-2 text-right">จำนวนขั้นต่ำ</th>
              <th scope="col" className="bg-[#fff8dc] px-2 py-2 text-right">ยอดสั่งซื้อ</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((line) => {
              const zero = !numberOf.has(line.id)
              return (
                <tr key={line.id} className={`border-b border-[#edf3f3] align-top ${zero ? 'text-[#8ba0a5] print:hidden' : ''}`}>
                  <td className="px-2 py-2 text-center tabular-nums">{numberOf.get(line.id) ?? '—'}</td>
                  <td className="px-2 py-2"><span className="mono">{line.itemCode}</span> · {line.itemName}{line.catalogNo ? <span className="block text-xs text-[#6a838c]">Cat. No. {line.catalogNo}</span> : null}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{fmt(line.issued30d)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{fmt(line.stockBalance)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{fmt(line.minimumStock)}</td>
                  <td className="bg-[#fffbea] px-2 py-2 text-right tabular-nums"><strong>{fmt(line.orderQuantity)}</strong> <span className="text-xs">{line.unit}</span></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <footer className="grid gap-6 break-inside-avoid">
        <p className="text-sm">รวม {printed.length} รายการ · หน่วยนับตามทะเบียนสินค้า</p>
        <div className="grid gap-6 sm:grid-cols-2 print:grid-cols-2">
          <div className="grid justify-items-center gap-1 text-center text-sm">
            {header.signaturePng ? <img src={header.signaturePng} alt="ลายเซ็นผู้สั่งซื้อ" className="h-16 w-auto object-contain" /> : <span className="h-16" aria-hidden="true" />}
            <p>ลงชื่อ ......................................................</p>
            <p>( {signerName} )</p>
            <p>ผู้สั่งซื้อ</p>
          </div>
          {header.acknowledgedAt && header.acknowledgedByName ? (
            <div className="grid justify-items-center gap-1 text-center text-sm" aria-label="ผู้แทนขาย">
              {header.sellerSignaturePng ? <img src={header.sellerSignaturePng} alt="ลายเซ็นผู้แทนขาย" className="h-16 w-auto object-contain" /> : <span className="h-16" aria-hidden="true" />}
              <p>ลงชื่อ ......................................................</p>
              <p>( {header.acknowledgedByName} )</p>
              <p>ผู้แทนขาย · {formatThaiDate(header.acknowledgedAt)}</p>
            </div>
          ) : null}
        </div>
      </footer>
    </article>
  )
}
