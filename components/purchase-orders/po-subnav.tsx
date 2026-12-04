'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { FilePlus2, History, LayoutList } from 'lucide-react'

const items = [
  { href: '/purchase-orders', label: 'สร้างใบสั่งซื้อ', icon: FilePlus2, staffOnly: true, match: (p: string) => p === '/purchase-orders' || /^\/purchase-orders\/[0-9a-f-]{36}$/i.test(p) },
  { href: '/purchase-orders/history', label: 'ประวัติใบสั่งซื้อ', icon: History, staffOnly: false, match: (p: string) => p.startsWith('/purchase-orders/history') },
  { href: '/purchase-orders/templates', label: 'จัดการ Template', icon: LayoutList, staffOnly: true, match: (p: string) => p.startsWith('/purchase-orders/templates') },
]

export function PoSubnav({ staff }: { staff: boolean }) {
  const pathname = usePathname()
  const visible = items.filter((item) => staff || !item.staffOnly)
  if (visible.length < 2) return null
  return (
    <nav aria-label="เมนูใบสั่งซื้อ" className="grid grid-cols-3 gap-2 print:hidden">
      {visible.map(({ href, label, icon: Icon, match }) => {
        const active = match(pathname)
        return (
          <Link key={href} href={href} aria-current={active ? 'page' : undefined}
            className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-md px-2 text-center text-xs font-semibold transition sm:text-sm ${active ? 'bg-[#0b7f76] text-white' : 'border border-[#c9dadd] bg-white text-[#244854] hover:bg-[#f7fbfb]'}`}>
            <Icon className="hidden size-4 sm:inline" aria-hidden="true" /> {label}
          </Link>
        )
      })}
    </nav>
  )
}
