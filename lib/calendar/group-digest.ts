import { digestRows, digestSections, type DigestDay } from './rules'
import type { CalendarBook } from './types'

export function groupDigestCalendars(calendars: CalendarBook[], defaultGroup?: string, legacyGroup?: string) {
  const groups = new Map<string, CalendarBook[]>()
  for (const calendar of calendars.filter((c) => c.isActive)) {
    const destination = calendar.lineGroupId?.trim() || defaultGroup?.trim() || legacyGroup?.trim()
    if (!destination) throw new Error('ยังไม่ได้ตั้งค่ากลุ่ม LINE สำหรับปฏิทิน')
    groups.set(destination, [...(groups.get(destination) ?? []), calendar])
  }
  return groups
}

export interface DigestCalendar {
  calendarId: string
  calendarName: string
  days: DigestDay[]
  calendarUrl?: string
}

export function buildGroupDigest(today: string, calendars: DigestCalendar[]) {
  const active = calendars.map((calendar) => ({ ...calendar, sections: digestSections(today, calendar.days) })).filter((c) => c.sections.length)
  const dates = [...new Set(active.flatMap((c) => c.sections.map((s) => s.date)))].sort()
  const body: Record<string, unknown>[] = []
  const text = ['📅 แจ้งล่วงหน้า · Genomics-CBH']
  for (const date of dates) {
    const first = active.flatMap((c) => c.sections).find((s) => s.date === date)!
    const label = `${first.isTomorrow ? 'พรุ่งนี้ · ' : ''}${first.label}`
    text.push(`\n\n${label}${first.holidayName ? ` (${first.holidayName})` : ''}`)
    body.push({ type: 'text', text: label, weight: 'bold', size: 'md', color: '#173d50', wrap: true, margin: body.length ? 'lg' : 'none' })
    if (first.holidayName) body.push({ type: 'text', text: first.holidayName, size: 'xs', color: '#b73a5c', wrap: true, margin: 'xs' })
    let index = 0
    for (const calendar of active) {
      const section = calendar.sections.find((s) => s.date === date)
      if (!section) continue
      if (index++) body.push({ type: 'separator', margin: 'lg', color: '#e1eaeb' })
      body.push({ type: 'text', text: calendar.calendarName, size: 'sm', weight: 'bold', color: '#173d50', wrap: true, margin: 'lg' })
      body.push(...digestRows(section.rows))
      text.push(`\n\n${calendar.calendarName}\n${section.rows.map((r) => `${r.emoji} ${r.typeName}${r.people ? `: ${r.people}` : ''}`).join('\n')}`)
    }
  }
  const buttons = active.filter((c) => c.calendarUrl).map((c) => ({
    type: 'button', style: 'primary', color: '#0b7f76', height: 'sm',
    action: { type: 'uri', label: buttonLabel(c.calendarName), uri: c.calendarUrl! },
  }))
  const plain = text.join('')
  const flex = {
    type: 'flex', altText: plain.length > 400 ? `${plain.slice(0, 397)}…` : plain,
    contents: {
      type: 'bubble', size: 'mega',
      header: { type: 'box', layout: 'vertical', backgroundColor: '#0b7f76', paddingAll: '16px', contents: [
        { type: 'text', text: '📅 แจ้งล่วงหน้า', weight: 'bold', size: 'lg', color: '#ffffff' },
        { type: 'text', text: 'Genomics-CBH', size: 'xs', color: '#cce7eb', margin: 'xs' },
      ] },
      body: { type: 'box', layout: 'vertical', paddingAll: '16px', contents: body },
      footer: { type: 'box', layout: 'vertical', paddingAll: '12px', spacing: 'sm', contents: buttons },
      styles: { header: { separator: false } },
    },
  }
  if (!buttons.length) delete (flex.contents as { footer?: unknown }).footer
  const textMessages: { type: 'text'; text: string }[] = []
  // LINE counts UTF-16 code units. Do not split surrogate pairs or drop content.
  for (let start = 0; start < plain.length;) {
    let end = Math.min(start + 5000, plain.length)
    if (end < plain.length && /[\uD800-\uDBFF]/.test(plain[end - 1])) end--
    textMessages.push({ type: 'text', text: plain.slice(start, end) })
    start = end
  }
  if (textMessages.length > 5) throw new Error('รายการแจ้ง LINE ยาวเกินขนาดที่ส่งได้ กรุณาตรวจรายการปฏิทิน')
  const longText = (value: unknown): boolean => {
    if (!value || typeof value !== 'object') return false
    if ('text' in value && typeof value.text === 'string' && value.text.length > 2000) return true
    return Object.values(value).some(longText)
  }
  return { flex, text: plain, textMessages, useText: longText(flex.contents) || new TextEncoder().encode(JSON.stringify(flex.contents)).length > 30_000, calendarIds: active.map((c) => c.calendarId) }
}

function buttonLabel(name: string) {
  const label = name === 'ปฏิทินทีม' ? 'เปิดปฏิทินทีม' : `เปิด ${name}`
  return label.length > 40 ? `${label.slice(0, 39)}…` : label
}
