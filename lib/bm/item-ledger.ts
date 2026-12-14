import type { StockTransaction } from './types'

// Item ledger is a projection only. The original transaction remains immutable.
export function getItemTransactions(transactions: StockTransaction[], itemId: string): StockTransaction[] {
  return transactions.flatMap((transaction) => {
    const lines = transaction.lines.filter((line) => line.itemId === itemId)
    if (!lines.length) return []
    return [{
      ...transaction,
      lines,
      // Reverse operates on the entire transaction, never a projected subset.
      canReverse: transaction.canReverse && lines.length === transaction.lines.length,
    }]
  })
}
