import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const sql = readFileSync(join(process.cwd(), 'supabase/migrations/202612040004_bm_item_import.sql'), 'utf8')
const lower = sql.toLowerCase()

describe('Item Master import migration (CHEM-IMMUNO port)', () => {
  it('lets Admin and Staff create items, checked in the database', () => {
    expect(sql).toContain("perform public.bm_require_role(p_actor, array['Admin', 'Staff']);")
    expect(sql).not.toContain("'SalesRep'")
  })

  it('refuses duplicates instead of guessing', () => {
    for (const code of ['BM_ITEM_CODE_TAKEN', 'BM_ITEM_NAME_TAKEN', 'BM_ITEM_SUPPLIER_CODE_TAKEN']) expect(sql).toContain(`'${code}'`)
    expect(sql).toContain("ltrim(i.catalog_no_normalized, '0')")
  })

  it('creates only new items, their vendor link and approved supplier codes; never stock or existing items', () => {
    expect(lower).not.toMatch(/insert\s+into\s+public\.bm_stock_(transactions|movement_lines|lots)/)
    expect(lower).not.toMatch(/update\s+public\.bm_stock_items/)
    expect(lower).not.toMatch(/delete\s+from\s+public\.bm_stock_items/)
    expect(sql).toContain('insert into public.bm_stock_item_vendors')
    expect(sql).toContain("'approved', p_actor, p_actor, now()")
  })

  it('keeps one open review and immutable import evidence', () => {
    expect(sql).toContain("create unique index if not exists bm_item_import_one_preview on public.bm_item_import_batches(status) where status = 'preview'")
    expect(sql).toContain("raise exception 'BM_ITEM_IMPORT_IMMUTABLE'")
    expect(sql).toContain("raise exception 'BM_ITEM_IMPORT_EDIT_MISSING'")
  })

  it('grants functions to the service role only', () => {
    expect(sql).toContain("execute format('grant execute on function public.%s to service_role', v_fn);")
    expect(sql).toContain("'apply_bm_item_import(uuid,uuid,jsonb)'")
  })
})
