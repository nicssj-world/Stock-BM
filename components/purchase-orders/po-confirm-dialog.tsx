'use client'

import { useEffect, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button, Notice } from '@/components/ui'

/** Small modal used by the purchase-order screens (same look as the stock dialogs). */
export function PoConfirmDialog({ open, title, children, confirmLabel, cancelLabel = 'ยกเลิก', pendingLabel = 'กำลังบันทึก…', pending = false, error = '', danger = false, onConfirm, onClose }: {
  open: boolean
  title: string
  children: ReactNode
  confirmLabel: string
  cancelLabel?: string
  pendingLabel?: string
  pending?: boolean
  error?: string
  danger?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  useEffect(() => {
    if (!open) return
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !pending) onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [open, pending, onClose])

  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#08242b]/35 p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:items-center sm:pb-3 print:hidden" onClick={() => { if (!pending) onClose() }}>
      <div role="dialog" aria-modal="true" aria-labelledby="po-dialog-title" className="max-h-[90dvh] w-full overflow-y-auto rounded-lg border border-[#d6e2e3] bg-white shadow-[0_-18px_40px_rgba(20,64,72,0.18)] sm:max-w-md sm:rounded-xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-[#e0e9ea] px-4 py-3">
          <h2 id="po-dialog-title" className="font-bold text-[#173d50]">{title}</h2>
          <button type="button" onClick={onClose} disabled={pending} aria-label="ปิด" className="-m-1 inline-flex size-9 items-center justify-center rounded-md text-[#6a838c] hover:bg-[#eef5f4]"><X className="size-4" /></button>
        </div>
        <div className="space-y-3 px-4 py-4 text-sm text-[#244854]">
          {children}
          {error ? <Notice tone="danger">{error}</Notice> : null}
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-[#e0e9ea] px-4 py-3">
          <Button type="button" variant="secondary" onClick={onClose} disabled={pending}>{cancelLabel}</Button>
          <Button type="button" variant={danger ? 'danger' : 'primary'} onClick={onConfirm} disabled={pending} aria-busy={pending}>{pending ? pendingLabel : confirmLabel}</Button>
        </div>
      </div>
    </div>
  )
}
