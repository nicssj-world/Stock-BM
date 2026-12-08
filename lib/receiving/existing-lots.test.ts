import { describe, expect, it } from 'vitest'
import { findReceivingLot, searchReceivingLots } from './existing-lots'
import type { ReceivingLot } from './types'

const lots: ReceivingLot[] = [
  { id: 'a', itemId: 'item-1', lotNumber: '06696', expiryDate: '2027-05-31' },
  { id: 'b', itemId: 'item-2', lotNumber: '06696', expiryDate: '2028-01-01' },
  { id: 'c', itemId: 'item-1', lotNumber: 'ABC-123', expiryDate: null },
]

describe('existing receiving lot selection', () => {
  it('resolves the canonical lot by item and exact identifier, retaining leading zeroes', () => {
    expect(findReceivingLot(lots, 'item-1', ' 06696 ')).toEqual(lots[0])
    expect(findReceivingLot(lots, 'item-2', '06696')).toEqual(lots[1])
    expect(findReceivingLot(lots, 'item-1', '6696')).toBeUndefined()
    expect(findReceivingLot(lots, 'item-1', 'abc-123')).toBeUndefined()
  })
  it('searches partial identifiers case-insensitively, only for the selected item', () => {
    expect(searchReceivingLots(lots, 'item-1', '669', '2026-12-08')).toEqual([lots[0]])
    expect(searchReceivingLots(lots, 'item-1', 'abc', '2026-12-08')).toEqual([lots[2]])
    expect(searchReceivingLots(lots, 'item-1', '', '2026-12-08')).toEqual([lots[0], lots[2]])
  })
  it('hides expired lots from searches but retains exact identity for validation', () => {
    expect(searchReceivingLots(lots, 'item-1', '06696', '2027-05-31')).toEqual([lots[0]])
    expect(searchReceivingLots(lots, 'item-1', '06696', '2027-06-01')).toEqual([])
    expect(findReceivingLot(lots, 'item-1', '06696')).toEqual(lots[0])
  })
  it('supports new lots, missing expiry, and no item or fixture list', () => {
    expect(findReceivingLot(lots, 'item-1', 'new')).toBeUndefined()
    expect(findReceivingLot(lots, 'item-1', 'ABC-123')?.expiryDate).toBeNull()
    expect(searchReceivingLots(lots, null, '')).toEqual([])
    expect(searchReceivingLots(undefined, 'item-1', '')).toEqual([])
  })
})
