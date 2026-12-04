import { describe, expect, it } from 'vitest'
import type { SupplierBillRow } from '@/lib/receiving/supplier-bill'
import { buildImportCandidates, newItemProblem } from '@/lib/stock/item-import'

const row = (excelRow: number, rdthCode: string, materialNo: string, description = 'Reagent', lot = 'L1'): SupplierBillRow =>
  ({ excelRow, billNumber: 'B1', billDate: '2026-12-04', customerPo: 'consignment', rdthCode, materialNo, description, lot, expiry: '2027-12-31', quantity: 1 })

describe('Item Master import candidates', () => {
  it('merges LOT rows of one product and keeps their Excel rows', () => {
    const candidates = buildImportCandidates([row(2, '0911', 'M1', 'A', 'L1'), row(3, '0911', 'M1', 'A', 'L2'), row(4, '0922', 'M2', 'B')], [])
    expect(candidates.map((c) => [c.rdthCode, c.excelRows, c.matchStatus])).toEqual([['0911', [2, 3], 'missing'], ['0922', [4], 'missing']])
  })

  it('matches existing items by Catalog/REF, including without leading zeros, and by approved supplier codes', () => {
    const items = [{ id: 'i1', itemCode: 'BM01', catalogNo: '0911' }, { id: 'i2', itemCode: 'BM02', catalogNo: null }]
    const aliases = [{ codeKind: 'material' as const, codeNormalized: 'M2', stockItemId: 'i2' }]
    const candidates = buildImportCandidates([row(2, '911', 'M1'), row(3, 'X', 'M2'), row(4, 'Y', 'M3')], items, aliases)
    expect(candidates.map((c) => [c.matchStatus, c.stockItemId])).toEqual([['matched', 'i1'], ['matched', 'i2'], ['missing', null]])
  })

  it('marks a code that appears with two different partners as a duplicate, never guessing', () => {
    const candidates = buildImportCandidates([row(2, 'R1', 'M1'), row(3, 'R1', 'M9'), row(4, 'R2', 'M2'), row(5, 'R3', 'M2')], [])
    expect(candidates.map((c) => c.matchStatus)).toEqual(['duplicate', 'duplicate', 'duplicate', 'duplicate'])
  })

  it('reports a code that points to two items as a conflict', () => {
    const items = [{ id: 'i1', itemCode: 'A', catalogNo: 'R1' }, { id: 'i2', itemCode: 'B', catalogNo: 'R1' }]
    expect(buildImportCandidates([row(2, 'R1', 'M1')], items)[0].matchStatus).toBe('conflict')
  })

  it('validates new item fields like the Admin form', () => {
    const ok = { itemCode: 'R1', name: 'Reagent', categoryId: 'c', unit: 'kit', minimumStock: 0, expiryWarningDays: 90, trackLot: true, trackExpiry: true }
    expect(newItemProblem(ok)).toBeNull()
    expect(newItemProblem({ ...ok, trackLot: false })).toMatch('Lot')
    expect(newItemProblem({ ...ok, categoryId: '' })).toMatch('หมวด')
    expect(newItemProblem({ ...ok, minimumStock: -1 })).toMatch('ขั้นต่ำ')
  })
})
