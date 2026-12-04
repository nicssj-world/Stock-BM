'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Bell, CheckCheck, ChevronLeft, ChevronRight, FileSpreadsheet, X } from 'lucide-react'
import { formatThaiDateTime } from '@/lib/bm/thai-date'
import { EMPTY_INBOX, NOTIFICATION_PAGE_SIZE, notificationHref, notificationStatusLabels, type NotificationInbox, type NotificationItem } from '@/lib/purchase-orders/notifications'

/**
 * New delivery notes from sales representatives (CHEM-IMMUNO NotificationBell).
 * Owner decision: no Realtime. The inbox reloads when a page opens, when the tab becomes visible
 * again, and when the bell is opened.
 */
export function NotificationBell({ receivingEnabled, panelId, tone = 'dark' }: { receivingEnabled: boolean; panelId: string; tone?: 'dark' | 'light' }) {
  const router = useRouter()
  const pathname = usePathname()
  const [inbox, setInbox] = useState<NotificationInbox>(EMPTY_INBOX)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [offset, setOffset] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const request = useRef<AbortController | null>(null)
  const activeOffset = useRef(0)

  const refresh = useCallback(async (nextOffset = activeOffset.current) => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const load = async (pageOffset: number) => {
      const response = await fetch(`/api/notifications?offset=${pageOffset}`, { cache: 'no-store', signal: controller.signal })
      if (!response.ok) throw new Error('load')
      return (await response.json()) as NotificationInbox
    }
    try {
      let data = await load(nextOffset)
      if (controller.signal.aborted) return
      if (nextOffset > 0 && data.items.length === 0) {
        nextOffset = 0
        data = await load(0)
        if (controller.signal.aborted) return
      }
      activeOffset.current = nextOffset
      setOffset(nextOffset)
      setInbox(data)
      setError('')
    } catch {
      if (!controller.signal.aborted) setError('โหลดการแจ้งเตือนไม่สำเร็จ กรุณาลองใหม่')
    }
  }, [])

  useEffect(() => {
    const update = () => { if (document.visibilityState === 'visible') void refresh() }
    const first = window.setTimeout(() => void refresh(0), 0)
    window.addEventListener('focus', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearTimeout(first)
      request.current?.abort()
      window.removeEventListener('focus', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [refresh, pathname])

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); trigger.current?.focus() } }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [open])

  async function mark(id: string | null, item?: NotificationItem) {
    if (busy) return
    setBusy(true)
    try {
      const response = await fetch('/api/notifications', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) })
      if (!response.ok) throw new Error('mark')
      await refresh()
      if (item) { setOpen(false); router.push(notificationHref(item, receivingEnabled)) }
    } catch { setError('บันทึกสถานะอ่านไม่สำเร็จ กรุณาลองใหม่') }
    finally { setBusy(false) }
  }

  const triggerClass = tone === 'dark'
    ? 'border-white/15 bg-white/10 text-[#cce7eb] hover:bg-white/15 hover:text-white'
    : 'border-[#c9dadd] bg-white text-[#244854] hover:bg-[#f7fbfb]'

  return (
    <div ref={root} className="relative shrink-0 print:hidden">
      <button ref={trigger} type="button" aria-label={`การแจ้งเตือน${inbox.unread ? ` ยังไม่อ่าน ${inbox.unread} รายการ` : ''}`} aria-expanded={open} aria-controls={panelId}
        onClick={() => { setOpen((value) => !value); if (!open) void refresh(0) }}
        className={`relative inline-flex size-9 items-center justify-center rounded-md border transition focus-visible:ring-2 focus-visible:ring-[#7ee3d8] focus-visible:outline-none ${triggerClass}`}>
        <Bell className="size-4" aria-hidden="true" />
        {inbox.unread > 0 ? <span className="absolute -top-1.5 -right-1.5 min-w-5 rounded-full bg-[#c02a37] px-1 text-center text-[10px] leading-5 font-bold text-white">{inbox.unread > 99 ? '99+' : inbox.unread}</span> : null}
      </button>
      <span className="sr-only" role="status" aria-live="polite">ยังไม่ได้อ่าน {inbox.unread} รายการ</span>
      {open ? (
        <section id={panelId} aria-label="การแจ้งเตือน" className="fixed inset-x-3 top-16 z-50 max-h-[75dvh] overflow-hidden rounded-lg border border-[#d6e2e3] bg-white text-[#173d50] shadow-[0_18px_40px_rgba(20,64,72,0.22)] sm:left-auto sm:right-4 sm:w-96 lg:top-auto lg:right-auto lg:bottom-4 lg:left-[284px]">
          <div className="flex items-center justify-between gap-2 border-b border-[#e0e9ea] px-4 py-3">
            <h2 className="font-bold">การแจ้งเตือน</h2>
            <div className="flex items-center gap-1">
              <button type="button" disabled={busy || !inbox.unread} onClick={() => void mark(null)} className="inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-xs font-semibold text-[#0b7f76] hover:bg-[#eef5f4] disabled:opacity-40"><CheckCheck className="size-4" aria-hidden="true" /> อ่านทั้งหมด</button>
              <button type="button" aria-label="ปิดการแจ้งเตือน" onClick={() => { setOpen(false); trigger.current?.focus() }} className="inline-flex size-9 items-center justify-center rounded-md text-[#6a838c] hover:bg-[#eef5f4]"><X className="size-4" aria-hidden="true" /></button>
            </div>
          </div>
          {error ? <div className="p-3 text-sm"><p className="text-[#a83541]" role="alert">{error}</p><button type="button" className="mt-2 text-xs font-semibold text-[#0b7f76] underline" onClick={() => void refresh()}>ลองใหม่</button></div> : null}
          <div className="max-h-[55dvh] overflow-y-auto">
            {inbox.items.map((item) => (
              <button type="button" key={item.id} disabled={busy} onClick={() => void mark(item.id, item)}
                className={`flex w-full items-start gap-3 border-b border-[#edf3f3] px-4 py-3 text-left hover:bg-[#f7fbfb] ${item.readAt ? '' : 'bg-[#f1faf9]'}`}>
                <FileSpreadsheet className="mt-0.5 size-5 shrink-0 text-[#0b7f76]" aria-hidden="true" />
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="text-sm font-semibold">ได้รับใบส่งของใหม่</span>
                  <span className="text-sm break-words">{item.actorName ?? 'ผู้แนบไฟล์'} · {item.poNumber}</span>
                  <span className="text-xs break-all text-[#6a838c]">{item.fileName}</span>
                  <span className="flex flex-wrap items-center justify-between gap-1"><span className="text-xs text-[#6a838c]">{formatThaiDateTime(item.createdAt)}</span><span className="text-xs font-semibold text-[#0b7f76]">{notificationStatusLabels[item.status]} <ChevronRight className="inline size-3" aria-hidden="true" /></span></span>
                </span>
                {!item.readAt ? <span className="mt-1.5 size-2 shrink-0 rounded-full bg-[#0b7f76]" aria-label="ยังไม่ได้อ่าน" /> : null}
              </button>
            ))}
            {!inbox.items.length && !error ? <p className="p-6 text-center text-sm text-[#81979c]">ยังไม่มีการแจ้งเตือน</p> : null}
          </div>
          {inbox.total > NOTIFICATION_PAGE_SIZE ? (
            <div className="flex items-center justify-between border-t border-[#e0e9ea] px-3 py-2 text-xs">
              <button type="button" aria-label="หน้าก่อนหน้า" disabled={busy || offset === 0} onClick={() => void refresh(Math.max(0, offset - NOTIFICATION_PAGE_SIZE))} className="inline-flex size-9 items-center justify-center rounded-md disabled:opacity-40"><ChevronLeft className="size-4" aria-hidden="true" /></button>
              <span>{offset + 1}–{Math.min(offset + NOTIFICATION_PAGE_SIZE, inbox.total)} จาก {inbox.total}</span>
              <button type="button" aria-label="หน้าถัดไป" disabled={busy || offset + NOTIFICATION_PAGE_SIZE >= inbox.total} onClick={() => void refresh(offset + NOTIFICATION_PAGE_SIZE)} className="inline-flex size-9 items-center justify-center rounded-md disabled:opacity-40"><ChevronRight className="size-4" aria-hidden="true" /></button>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  )
}
