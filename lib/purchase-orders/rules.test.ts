import { describe, expect, it } from 'vitest'
import { addItems, belowMinimum, defaultOrderQuantity, newLine, orderedLineCount, parseOrderQuantity, printableLines, receivingProgress, refreshLines, searchItems, stepOrderQuantity, type PoItem, type PoMetric } from '@/lib/purchase-orders/rules'

// Ported from CHEM-IMMUNO-QMS tests/inventory/purchase-orders.test.ts (ROP -> minimum stock).
const metric = (itemId: string, minimumStock: number, stockBalance = 5, issued30d = 18): PoMetric => ({ itemId, issued30d, stockBalance, minimumStock })

describe('purchase-order rules', () => {
  it('starts each line at the minimum stock itself, never minimum − stock or issues − stock', () => {
    expect(newLine('p', metric('p', 15, 5, 18)).quantity).toBe('15')
    expect(defaultOrderQuantity(0)).toBe(0)
    expect(defaultOrderQuantity(12.2)).toBe(13)
    expect(defaultOrderQuantity(null)).toBeNull()
    expect(newLine('p', undefined).quantity).toBe('')
  })

  it('accepts whole units only, zero allowed, and refuses empty, negative or fractional input', () => {
    expect(parseOrderQuantity('0')).toEqual({ ok: true, value: 0 })
    expect(parseOrderQuantity(' 1,020 ')).toEqual({ ok: true, value: 1020 })
    for (const bad of ['', '-1', '1.5', 'NaN', 'abc', '10000001']) expect(parseOrderQuantity(bad).ok, bad).toBe(false)
    expect(stepOrderQuantity('0', -1)).toBe('0')
    expect(stepOrderQuantity('15', 1)).toBe('16')
    expect(stepOrderQuantity('', 1)).toBe('1')
  })

  it('keeps quantities the user set when numbers reload; only empty untouched lines pick up a number', () => {
    const metrics = new Map([['a', metric('a', 30)], ['b', metric('b', 7)], ['c', metric('c', 4)]])
    const lines = [{ itemId: 'a', quantity: '20', edited: true }, { itemId: 'b', quantity: '', edited: false }, { itemId: 'c', quantity: '9', edited: false }]
    expect(refreshLines(lines, metrics).map((line) => line.quantity)).toEqual(['20', '7', '9'])
  })

  it('skips duplicates when adding items', () => {
    const metrics = new Map([['a', metric('a', 10)], ['b', metric('b', 3)]])
    const lines = addItems([{ itemId: 'a', quantity: '99', edited: true }], ['a', 'b', 'b'], metrics)
    expect(lines.map((line) => [line.itemId, line.quantity])).toEqual([['a', '99'], ['b', '3']])
    expect(orderedLineCount([...lines, { itemId: 'c', quantity: '0', edited: true }])).toBe(2)
  })

  it('flags stock at or below the minimum and prints only lines above zero', () => {
    expect(belowMinimum(5, 15)).toBe(true)
    expect(belowMinimum(20, 15)).toBe(false)
    expect(printableLines([{ orderQuantity: 0 }, { orderQuantity: 3 }])).toEqual([{ orderQuantity: 3 }])
  })

  it('searches every match, excluding chosen and inactive items', () => {
    const item = (index: number, isActive = true): PoItem => ({ id: String(index), itemCode: `BM-${index}`, name: 'Reagent', catalogNo: `CAT-${index}`, unit: 'kit', isActive })
    const items = [...Array.from({ length: 250 }, (_, index) => item(index)), item(250, false)]
    const chosen = new Set(items.slice(0, 85).map((entry) => entry.id))
    const found = searchItems(items, chosen, 'bm')
    expect(found).toHaveLength(165)
    expect(found[0].id).toBe('85')
    expect(searchItems(items, chosen, 'cat-249').map((entry) => entry.id)).toEqual(['249'])
    expect(searchItems(items, chosen, '   ')).toEqual([])
  })

  it('reports receiving progress per ordered item from net received quantities', () => {
    const lines = [{ itemId: 'a', orderQuantity: 10 }, { itemId: 'b', orderQuantity: 4 }, { itemId: 'c', orderQuantity: 0 }]
    expect(receivingProgress(lines, []).label).toBe('รอรับเข้า')
    const partial = receivingProgress(lines, [{ itemId: 'a', received: 6 }])
    expect(partial.label).toBe('รับเข้าบางส่วน')
    expect(partial.rows).toEqual([
      { itemId: 'a', ordered: 10, received: 6, outstanding: 4, over: false },
      { itemId: 'b', ordered: 4, received: 0, outstanding: 4, over: false },
    ])
    const full = receivingProgress(lines, [{ itemId: 'a', received: 12 }, { itemId: 'b', received: 4 }])
    expect(full.label).toBe('รับครบ')
    expect(full.rows[0].over).toBe(true)
  })
})
