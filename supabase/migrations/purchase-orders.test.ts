import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const sql = readFileSync(join(process.cwd(), 'supabase/migrations/202612040001_bm_purchase_orders.sql'), 'utf8')
const roleSql = readFileSync(join(process.cwd(), 'supabase/migrations/202612040000_bm_sales_rep_role.sql'), 'utf8')
const lower = sql.toLowerCase()

describe('purchase order migration (CHEM-IMMUNO port)', () => {
  it('adds SalesRep as a restricted role without an RLS read role', () => {
    expect(roleSql).toContain("check (role in ('Admin', 'Staff', 'Assistant', 'Signer', 'SalesRep'))")
    expect(roleSql).toContain("and access.role not in ('Signer', 'SalesRep');")
  })

  it('keeps purchase orders away from the stock ledger and the live receive functions', () => {
    expect(lower).not.toMatch(/insert\s+into\s+public\.bm_stock_(transactions|movement_lines|lots)/)
    expect(lower).not.toMatch(/(update|delete\s+from)\s+public\.bm_stock_(transactions|movement_lines|lots|items)/)
    expect(lower).not.toMatch(/create\s+or\s+replace\s+function\s+public\.(receive_bm_stock|confirm_bm_receipt)/)
  })

  it('grants every function to the service role only', () => {
    for (const fn of ['save_bm_purchase_order(uuid,jsonb)', 'revise_bm_purchase_order(uuid,jsonb)', 'cancel_bm_purchase_order(uuid,uuid)',
      'delete_bm_purchase_order_draft(uuid,uuid)', 'confirm_bm_purchase_order_as_seller(uuid,uuid,boolean,integer)',
      'save_bm_purchase_order_template(uuid,jsonb)', 'delete_bm_purchase_order_template(uuid,uuid)', 'bm_purchase_order_metrics(uuid[])']) {
      expect(sql).toContain(`'${fn}'`)
    }
    expect(sql).toContain("execute format('revoke all on function public.%s from public, anon, authenticated', v_fn);")
    expect(sql).toContain("execute format('grant execute on function public.%s to service_role', v_fn);")
    expect(sql).toContain("notify pgrst, 'reload schema';")
  })

  it('checks roles inside the database and audits every material change', () => {
    expect(sql).toContain("public.bm_require_role(p_actor, array['SalesRep'])")
    for (const action of ['purchase-order.confirm', 'purchase-order.revise', 'purchase-order.cancel', 'purchase-order.seller-confirm',
      'purchase-order.template.save', 'purchase-order.template.delete', 'purchase-order.draft.delete']) {
      expect(sql).toContain(`'${action}'`)
    }
  })

  it('protects confirmed evidence with triggers and only attaches a saved signature on explicit JSON true', () => {
    expect(sql).toContain('create trigger bm_po_guard_order before update or delete on public.bm_purchase_orders')
    expect(sql).toContain('create trigger bm_po_guard_lines before insert or update or delete on public.bm_purchase_order_lines')
    expect(sql).toContain("case when p_use = 'true'::jsonb then")
    expect(sql).toContain("'PO-' || v_year::text || '-' || lpad(v_n::text, 4, '0')")
  })
})
