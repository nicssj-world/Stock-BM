import { describe, expect, it } from 'vitest'
import { buildGroupDigest, groupDigestCalendars } from './group-digest'
import type { DigestDay } from './rules'
import type { CalendarBook } from './types'

const day = (typeName: string, userName: string | null, title?: string): DigestDay[] => [{
  date: '2026-12-15', isOffDay: false, holidayName: null,
  entries: [{ typeName, userName, title, kind: 'duty', iconKey: 'clipboard', colorKey: 'green', sortOrder: 1, dayPart: 'full' }],
}]
const calendar = (id: string, lineGroupId: string | null = null): CalendarBook => ({ id, name: id, lineGroupId, isDefault: id === 'team', isActive: true, sortOrder: 1, colorKey: 'teal' })
const books = [
  { calendarId: 'team', calendarName: 'ปฏิทินทีม', days: day('OT CD4', 'Somrat M.'), calendarUrl: 'https://example.test/calendar?view=week&date=2026-12-15' },
  { calendarId: 'run', calendarName: 'NIPT RUN', days: day('EXT 1', null, 'Run 14.1'), calendarUrl: 'https://example.test/calendar?cal=run&view=week&date=2026-12-15' },
]

describe('merged calendar digest', () => {
  it('uses one date, distinct calendar headings and both working calendar actions', () => {
    const result = buildGroupDigest('2026-12-14', books)
    const json = JSON.stringify(result.flex)
    expect(json.match(/พรุ่งนี้ · อังคาร 15 ธ.ค./g)).toHaveLength(2) // body and altText
    expect(json).toContain('ปฏิทินทีม')
    expect(json).toContain('NIPT RUN')
    expect(json).toContain('Somrat M.')
    expect(json).toContain('Run 14.1')
    expect(json).toContain('"backgroundColor":"#0b7f76"')
    expect(result.flex.contents.footer.contents.map((b) => b.action)).toEqual([
      { type: 'uri', label: 'เปิดปฏิทินทีม', uri: books[0].calendarUrl },
      { type: 'uri', label: 'เปิด NIPT RUN', uri: books[1].calendarUrl },
    ])
    expect(result.text.match(/พรุ่งนี้ ·/g)).toHaveLength(1)
  })

  it('drops empty and off-day non-duty calendars, including their buttons', () => {
    const empty = { ...books[0], days: [{ ...day('ลา', 'A')[0], isOffDay: true, entries: [{ ...day('ลา', 'A')[0].entries[0], kind: 'leave' as const }] }] }
    const result = buildGroupDigest('2026-12-14', [empty, books[1]])
    expect(result.text).not.toContain('ปฏิทินทีม')
    expect(result.flex.contents.footer.contents).toHaveLength(1)
    expect(result.calendarIds).toEqual(['run'])
  })

  it('keeps titled people on separate lines and preserves type colors', () => {
    const days = day('ประชุม', 'เมย์', 'ประชุม QC')
    days[0].entries[0].colorKey = 'violet'
    const json = JSON.stringify(buildGroupDigest('2026-12-14', [{ ...books[0], days }]).flex.contents)
    expect(json).toContain('• เมย์')
    expect(json).toContain('ประชุม QC')
    expect(json).toContain('"color":"#6f4cbd"')
  })

  it('resolves environment fallbacks before grouping and ignores inactive calendars', () => {
    const groups = groupDigestCalendars([calendar('a'), calendar('b', 'same'), calendar('c', 'other'), { ...calendar('off'), isActive: false }], 'same', 'legacy')
    expect([...groups].map(([id, items]) => [id, items.map((c) => c.id)])).toEqual([['same', ['a', 'b']], ['other', ['c']]])
    expect([...groupDigestCalendars([calendar('a')], '', 'legacy').keys()]).toEqual(['legacy'])
    expect(() => groupDigestCalendars([calendar('a')], '', '')).toThrow('LINE')
  })

  it('never truncates oversized data: switches to bounded text messages', () => {
    const days = day('OT', 'A'.repeat(16000))
    const result = buildGroupDigest('2026-12-14', [{ ...books[0], days }])
    expect(result.useText).toBe(true)
    expect(result.textMessages.length).toBeGreaterThan(1)
    expect(result.textMessages.every((m) => m.text.length <= 5000)).toBe(true)
    expect(result.textMessages.map((m) => m.text).join('')).toBe(result.text)
  })
})
