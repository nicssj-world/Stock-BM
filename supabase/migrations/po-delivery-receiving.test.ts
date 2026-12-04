import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const sql = readFileSync(join(process.cwd(), 'supabase/migrations/202612040002_bm_po_delivery_receiving.sql'), 'utf8')
const lower = sql.toLowerCase()

describe('purchase-order delivery receiving migration (CHEM-IMMUNO port)', () => {
  it('guards delivery files in the database: upload rules on insert, no update or delete', () => {
    expect(sql).toContain('create trigger bm_po_delivery_attachment_guard before insert or update or delete on public.bm_attachments')
    expect(sql).toContain("if not ((v_role = 'SalesRep' and v_order.acknowledged_by = new.uploaded_by) or v_role = 'Admin') then")
    expect(sql).toContain("raise exception 'BM_PO_DELIVERY_IMMUTABLE'")
  })

  it('links one file to at most one receipt that is not cancelled, with one Bill identity', () => {
    expect(sql).toContain('receipt_id uuid not null unique references public.bm_receipts(id)')
    expect(sql).toContain("raise exception 'BM_PO_DELIVERY_BUSY'")
    expect(sql).toContain("raise exception 'BM_PO_DELIVERY_BILL_CONFLICT'")
    expect(sql).toContain('create trigger bm_po_delivery_link_guard before update or delete on public.bm_po_delivery_receipts')
  })

  it('never writes stock and leaves the live receive functions alone', () => {
    expect(lower).not.toMatch(/insert\s+into\s+public\.bm_stock_(transactions|movement_lines|lots)/)
    expect(lower).not.toMatch(/create\s+or\s+replace\s+function\s+public\.(receive_bm_stock|confirm_bm_receipt)\s*\(/)
    expect(sql).toContain("raise exception 'BM_PO_DELIVERY_NOT_RECEIVABLE'")
  })

  it('counts only confirmed, non-reversed receipts for the order items', () => {
    expect(sql).toContain("join public.bm_receipts r on r.id = l.receipt_id and r.status = 'confirmed'")
    expect(sql).toContain("rv.transaction_type = 'reversal'")
  })

  it('grants functions to the service role only', () => {
    expect(sql).toContain("execute format('revoke all on function public.%s from public, anon, authenticated', v_fn);")
    expect(sql).toContain("'link_bm_po_delivery_receipt(uuid,uuid,uuid,uuid,uuid,text,date)'")
  })
})
