import { describe, expect, it } from 'vitest'
import { formatDate, getExpiryState, sortLotsFefo, isLotExpired, bangkokDateKey } from '@/lib/bm/rules'
import type { StockLot } from '@/lib/bm/types'

function lot(id: string, expiryDate: string | null, createdAt = '2026-01-01T00:00:00Z'): StockLot {
  return {
    id,
    itemId: 'item',
    lotNumber: id,
    expiryDate,
    expiryState: getExpiryState(expiryDate, 90, '2026-06-12'),
    internalQrToken: id,
    manufacturerBarcode: null,
    createdAt,
    totalOnHand: 1,
    usableOnHand: 1,
    balances: [],
  }
}

describe('BM stock rules', () => {
  it('classifies expiry state with item warning days', () => {
    expect(getExpiryState(null, 90, '2026-06-12')).toBe('none')
    expect(getExpiryState('2026-06-11', 90, '2026-06-12')).toBe('expired')
    expect(getExpiryState('2026-07-01', 90, '2026-06-12')).toBe('expiring')
    expect(getExpiryState('2027-01-01', 90, '2026-06-12')).toBe('ok')
  })

  it('expires only after the labelled calendar date in Bangkok', () => {
    const beforeMidnight = bangkokDateKey('2026-12-08T16:59:59Z')
    const afterMidnight = bangkokDateKey('2026-12-08T17:00:00Z')
    expect(beforeMidnight).toBe('2026-12-08')
    expect(afterMidnight).toBe('2026-12-09')
    expect(isLotExpired('2026-12-07', beforeMidnight)).toBe(true)
    expect(isLotExpired('2026-12-08', beforeMidnight)).toBe(false)
    expect(isLotExpired('2026-12-08', afterMidnight)).toBe(true)
    expect(isLotExpired('2026-12-09', beforeMidnight)).toBe(false)
    expect(isLotExpired(null, afterMidnight)).toBe(false)
  })

  it('sorts lots by FEFO with no-expiry last', () => {
    expect(sortLotsFefo([lot('C', null), lot('A', '2026-08-01'), lot('B', '2026-07-01')]).map((item) => item.id)).toEqual(['B', 'A', 'C'])
  })

  it('formats date-only values and timestamps without crashing', () => {
    expect(formatDate('2026-08-23T03:00:00.000Z')).toBe(formatDate('2026-08-23'))
    expect(formatDate('not-a-date')).toBe('-')
  })
})
