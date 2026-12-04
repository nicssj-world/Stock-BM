import { describe, expect, it, vi } from 'vitest'
import type { BmActor, BmRole } from '@/lib/bm/types'
import type { PoDocumentHeader } from '@/lib/purchase-orders/types'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => { throw new Error('no database in unit tests') } }))
const { canViewOrder, orderPermissions, throwPoError } = await import('@/lib/server/purchase-orders')

const actor = (id: string, role: BmRole): BmActor => ({ id, ephisId: id, displayName: id, genomicRole: 'CBH-Staff', role })
const header = (patch: Partial<PoDocumentHeader>): PoDocumentHeader => ({
  id: 'po', poNumber: 'PO-2569-0001', status: 'ordered', templateId: null, templateName: null, createdBy: 'staff', createdByName: 'Staff',
  createdAt: '', updatedAt: '', confirmedAt: '', usagePeriodStart: '', usagePeriodEnd: '', acknowledgedAt: null, acknowledgedBy: null,
  acknowledgedByName: null, signerName: null, signaturePng: null, sellerSignaturePng: null, orderRevision: 0, ...patch,
})

describe('purchase-order visibility', () => {
  it('keeps drafts private to their creator and away from sales representatives', () => {
    const draft = header({ status: 'draft', poNumber: null })
    expect(canViewOrder(actor('staff', 'Staff'), draft)).toBe(true)
    expect(canViewOrder(actor('other', 'Staff'), draft)).toBe(false)
    expect(canViewOrder(actor('admin', 'Admin'), draft)).toBe(false)
    expect(canViewOrder(actor('staff', 'SalesRep'), draft)).toBe(false)
  })

  it('shows confirmed and cancelled orders to stock staff and sales representatives only', () => {
    for (const status of ['ordered', 'cancelled'] as const) {
      expect(canViewOrder(actor('rep', 'SalesRep'), header({ status }))).toBe(true)
      expect(canViewOrder(actor('other', 'Staff'), header({ status }))).toBe(true)
      expect(canViewOrder(actor('a', 'Assistant'), header({ status }))).toBe(false)
      expect(canViewOrder(actor('s', 'Signer'), header({ status }))).toBe(false)
    }
  })
})

describe('purchase-order permissions', () => {
  it('lets the creator or an Admin revise and cancel before the seller acknowledges', () => {
    expect(orderPermissions(actor('staff', 'Staff'), header({}))).toEqual({ canEdit: true, canCancel: true, canSellerConfirm: false })
    expect(orderPermissions(actor('admin', 'Admin'), header({}))).toEqual({ canEdit: true, canCancel: true, canSellerConfirm: false })
    expect(orderPermissions(actor('other', 'Staff'), header({}))).toEqual({ canEdit: false, canCancel: false, canSellerConfirm: false })
  })

  it('stops revisions after acknowledgement and lets only a SalesRep acknowledge an open order', () => {
    expect(orderPermissions(actor('staff', 'Staff'), header({ acknowledgedAt: '2026-12-04' })).canEdit).toBe(false)
    expect(orderPermissions(actor('rep', 'SalesRep'), header({}))).toEqual({ canEdit: false, canCancel: false, canSellerConfirm: true })
    expect(orderPermissions(actor('rep', 'SalesRep'), header({ acknowledgedAt: '2026-12-04' })).canSellerConfirm).toBe(false)
    expect(orderPermissions(actor('rep', 'SalesRep'), header({ status: 'cancelled' })).canSellerConfirm).toBe(false)
  })

  it('maps database codes to Thai messages and hides unknown database errors', () => {
    expect(() => throwPoError({ message: 'BM_PO_REVISION_CHANGED' })).toThrow('ใบสั่งซื้อถูกแก้ไขแล้ว')
    expect(() => throwPoError({ message: 'relation "x" does not exist' })).toThrow('บันทึกใบสั่งซื้อไม่สำเร็จ')
    expect(() => throwPoError(null)).not.toThrow()
  })
})
