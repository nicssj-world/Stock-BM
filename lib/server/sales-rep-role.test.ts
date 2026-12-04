import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { asBmRole, isRestrictedRole } from '@/lib/bm/roles'

// SalesRep (a supplier's sales representative) is denied by default. Only
// purchase-order routes and the person's own signature let it in.
function routes(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? routes(path) : name === 'route.ts' ? [path.replaceAll('\\', '/')] : []
  })
}

const auth = readFileSync('lib/server/auth.ts', 'utf8')
const body = (start: string, end: string) => auth.slice(auth.indexOf(start), auth.indexOf(end))

describe('SalesRep role', () => {
  it('is parsed as its own role, never as Staff', () => {
    expect(asBmRole('SalesRep')).toBe('SalesRep')
    expect(isRestrictedRole('SalesRep')).toBe(true)
    for (const file of ['lib/server/calendar.ts', 'lib/server/monthly-tasks.ts', 'lib/server/users.ts', 'lib/server/morning-talk.ts', 'lib/server/auth.ts']) {
      expect(readFileSync(file, 'utf8'), file).toMatch(/from '@\/lib\/bm\/roles'/)
    }
  })

  it('is rejected by the shared helpers that every other route uses', () => {
    expect(body('export async function requireAnyActor()', 'export async function requirePurchaseOrderActor()')).toContain("if (actor.role === 'SalesRep') throw")
    expect(body('export async function requireActor()', 'export async function requireStockAdmin()')).toContain('await requireAnyActor()')
    expect(body('export async function requirePageActor()', 'export async function requireFullPageActor()')).toContain("actor.role === 'SalesRep') redirect")
    expect(body('export async function requireSigningPageActor()', 'export async function requireSignaturePageActor()')).toContain("if (actor.role === 'SalesRep') redirect")
  })

  it('reaches only purchase-order routes and its own signature', () => {
    const opened = routes('app/api').filter((path) => /requirePurchaseOrderActor|requireSignatureOwner/.test(readFileSync(path, 'utf8')))
    for (const path of opened) expect(path).toMatch(/^app\/api\/(purchase-orders\/|notifications\/|me\/signature\/route\.ts$|vendors\/signer\/route\.ts$)/)
  })

  it('has no direct table access in the database', () => {
    expect(readFileSync('supabase/migrations/202612040000_bm_sales_rep_role.sql', 'utf8')).toContain("and access.role not in ('Signer', 'SalesRep')")
  })

  it('is excluded from Morning Talk participants', () => {
    expect(readFileSync('lib/server/morning-talk.ts', 'utf8')).toContain("user.active && user.role !== 'SalesRep'")
  })
})

describe('purchase-order delivery notes in the generic attachment routes', () => {
  it('cannot be listed, uploaded or deleted through the generic routes', () => {
    const route = readFileSync('app/api/attachments/route.ts', 'utf8')
    expect(route.match(/entityType === DELIVERY_ENTITY_TYPE/g)?.length).toBe(2)
    const attachments = readFileSync('lib/server/attachments.ts', 'utf8')
    // Refused before the stored file is removed.
    for (const fn of ['export async function deleteAttachment(', 'export async function deleteStoredAttachment(', 'export async function deleteEntityAttachments(']) {
      const body = attachments.slice(attachments.indexOf(fn))
      expect(body.indexOf('DELIVERY_ENTITY_TYPE'), fn).toBeGreaterThan(-1)
      expect(body.indexOf('DELIVERY_ENTITY_TYPE'), fn).toBeLessThan(body.indexOf('.remove('))
    }
  })
})
