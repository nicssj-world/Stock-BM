import { describe, expect, it } from 'vitest'
import { getItemTransactions } from './item-ledger'
import type { StockTransaction, StockTransactionLine } from './types'

function line(itemId: string, lotNumber: string, quantity: number, unit = 'กล่อง', locationCode = 'BM01'): StockTransactionLine {
  return { itemId, itemCode: itemId, itemName: itemId, lotId: lotNumber, lotNumber, unit, locationId: locationCode, locationCode, locationName: locationCode, quantity }
}

function transaction(lines: StockTransactionLine[], options: Partial<StockTransaction> = {}): StockTransaction {
  return { id: 'tx1', transactionType: 'receive', reference: null, purpose: null, note: null, overrideReason: null, sourceTransactionId: null, reversedByTransactionId: null, createdBy: 'admin', createdByName: 'Admin', createdAt: '2026-12-14T02:21:28Z', canReverse: true, lines, ...options }
}

describe('item movement ledger', () => {
  it('projects the nine-line BM08 receipt to P13456 +4 only, without modifying the original bundle', () => {
    const receipt = transaction([
      line('HCV', 'N29106', 1), line('BM08', 'P13456', 4), line('BM05', '26034980', 2),
      line('BM03', '26009904', 1), line('BM13', 'N23788', 3, 'ขวด'), line('BM14', 'N29736', 2, 'ขวด'),
      line('HPV', 'P01272', 2), line('HBV', 'P05675', 1), line('HIV', 'N28266', 5),
    ])
    const result = getItemTransactions([receipt], 'BM08')
    expect(result).toHaveLength(1)
    expect(result[0].lines).toEqual([receipt.lines[1]])
    expect(result[0].canReverse).toBe(false)
    expect(receipt.lines).toHaveLength(9)
    expect(receipt.canReverse).toBe(true)
    expect(getItemTransactions([receipt], 'BM13')[0].lines[0].unit).toBe('ขวด')
    expect(getItemTransactions([receipt], 'missing')).toEqual([])
  })

  it('keeps every lot of one item and allows an otherwise eligible single-item reversal', () => {
    const receipt = transaction([line('BM08', 'A', 2), line('BM08', 'B', 3)])
    const [result] = getItemTransactions([receipt], 'BM08')
    expect(result.lines).toEqual(receipt.lines)
    expect(result.canReverse).toBe(true)
  })

  it('preserves both legs of a move, negative issues, and reversal status', () => {
    const move = transaction([line('BM08', 'A', -2), line('BM08', 'A', 2, 'กล่อง', 'BM02')], { transactionType: 'move' })
    const issue = transaction([line('BM08', 'A', -1)], { id: 'tx2', transactionType: 'issue', canReverse: false, reversedByTransactionId: 'tx3' })
    const reversal = transaction([line('BM08', 'A', 1)], { id: 'tx3', transactionType: 'reversal', canReverse: false, sourceTransactionId: 'tx2' })
    expect(getItemTransactions([move, issue, reversal], 'BM08')).toEqual([move, issue, reversal])
  })

  it('omits empty and unrelated transactions without changing ordering', () => {
    const a = transaction([line('BM08', 'A', 1)], { id: 'a' })
    const b = transaction([line('BM08', 'B', 2)], { id: 'b', canReverse: false })
    expect(getItemTransactions([a, transaction([]), transaction([line('BM05', 'C', 1)]), b], 'BM08')).toEqual([a, b])
    expect(getItemTransactions([], 'BM08')).toEqual([])
  })
})
