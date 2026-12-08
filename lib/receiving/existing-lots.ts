import { isLotExpired } from '@/lib/bm/rules'
import type { ReceivingLot } from './types'

/** Lot numbers are identifiers: preserve leading zeroes and case as stored by the ledger. */
export function findReceivingLot(lots: readonly ReceivingLot[] | undefined, itemId: string | null, lotNumber: string): ReceivingLot | undefined {
  if (!itemId || !lotNumber.trim()) return undefined
  return lots?.find((lot) => lot.itemId === itemId && lot.lotNumber === lotNumber.trim())
}

export function searchReceivingLots(lots: readonly ReceivingLot[] | undefined, itemId: string | null, query: string, today?: string): ReceivingLot[] {
  if (!itemId) return []
  const needle = query.trim().toLocaleLowerCase('en-US')
  return (lots ?? []).filter((lot) => lot.itemId === itemId && !isLotExpired(lot.expiryDate, today) && lot.lotNumber.toLocaleLowerCase('en-US').includes(needle))
    .sort((a, b) => a.lotNumber.localeCompare(b.lotNumber) || a.id.localeCompare(b.id))
}
