'use client'

import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Activity, ArrowDownToLine, ArrowUpFromLine, BarChart3, BellRing, Biohazard, Boxes, Building2, CalendarCheck, CalendarDays, ClipboardCheck, ClipboardList, Dna, GitCompareArrows, FlaskConical, LineChart, LogOut, MoveRight, PenLine, QrCode, Settings, ShieldCheck, Thermometer, Users } from 'lucide-react'
import { isRestrictedRole, roleLabel } from '@/lib/bm/roles'
import type { BmActor } from '@/lib/bm/types'
import { api } from '@/components/ui'
import { NotificationBell } from '@/components/notification-bell'

type NavItem = { href: string; label: string; icon: typeof Activity }
type NavSection = { title: string; items: NavItem[] }

const homeSection: NavSection = {
  title: 'หน้าหลัก',
  items: [
    { href: '/dashboard', label: 'หน้าหลัก / Home', icon: Activity },
    { href: '/calendar', label: 'ปฏิทิน / Calendar', icon: CalendarDays },
  ],
}

const stockSection: NavSection = {
  title: 'Stock',
  items: [
    { href: '/inventory', label: 'คลัง / Inventory', icon: Boxes },
    { href: '/movements', label: 'รับ-จ่าย / Movements', icon: MoveRight },
    { href: '/scan', label: 'สแกน / Scan', icon: QrCode },
    { href: '/purchase-orders', label: 'ใบสั่งซื้อ / Purchase orders', icon: ClipboardList },
    { href: '/reports', label: 'รายงาน / Reports & Audit', icon: BarChart3 },
    { href: '/vendors', label: 'ผู้ขาย / Vendors', icon: Building2 },
  ],
}

const receivingItem: NavItem = { href: '/receiving', label: 'รับเข้า / Receiving', icon: ArrowDownToLine }

const hpvManagementItem: NavItem = { href: '/hpv', label: 'HPV Genotype', icon: Dna }
const hivDrtManagementItem: NavItem = { href: '/hiv-drt', label: 'HIV DRT', icon: Biohazard }
const hivLabAlertManagementItem: NavItem = { href: '/hiv-alert', label: 'HIV LAB Alert', icon: BellRing }
const equipmentManagementItem: NavItem = { href: '/equipment', label: 'Equipment', icon: Settings }
const monthlyTasksItem: NavItem = { href: '/monthly-tasks', label: 'งานประจำเดือน / Monthly Tasks', icon: CalendarCheck }

const managementSection: NavSection = {
  title: 'Management',
  items: [hpvManagementItem, hivLabAlertManagementItem, hivDrtManagementItem, equipmentManagementItem],
}

const assistantManagementSection: NavSection = {
  title: 'Management',
  items: [hpvManagementItem, { href: '/morning-talk', label: 'Morning Talk', icon: Users }],
}

const qualitySection: NavSection = {
  title: 'Quality',
  items: [
    { href: '/iqc', label: 'IQC', icon: LineChart },
    { href: '/eqa', label: 'EQA', icon: ClipboardCheck },
  ],
}

const monitoringSection: NavSection = {
  title: 'Monitoring',
  items: [
    monthlyTasksItem,
    { href: '/morning-talk', label: 'Morning Talk', icon: Users },
    { href: '/environment', label: 'อุณหภูมิ / Temperature', icon: Thermometer },
    { href: '/lot-verification', label: 'Lot verification', icon: GitCompareArrows },
    { href: '/method-verification', label: 'Method verification', icon: FlaskConical },
  ],
}

// A Signer (approver from outside the unit) sees only what they sign.
const signerSection: NavSection = {
  title: 'ลงนามเอกสาร',
  items: [
    { href: '/eqa', label: 'EQA', icon: ClipboardCheck },
    { href: '/my-signature', label: 'ลายเซ็นของฉัน', icon: PenLine },
  ],
}

// A SalesRep (supplier's sales representative) sees only purchase orders and their own signature.
const salesRepSection: NavSection = {
  title: 'ใบสั่งซื้อ',
  items: [
    { href: '/purchase-orders/history', label: 'ใบสั่งซื้อ', icon: ClipboardList },
    { href: '/my-signature', label: 'ลายเซ็นของฉัน', icon: PenLine },
  ],
}

export function AppShell({ actor, receivingEnabled, children }: { actor: BmActor; receivingEnabled?: boolean; children: React.ReactNode }) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const router = useRouter()
  const sections: NavSection[] = actor.role === 'Signer'
    ? [signerSection]
    : actor.role === 'SalesRep'
    ? [salesRepSection]
    : actor.role === 'Assistant'
    ? [assistantManagementSection]
    : [homeSection, { ...stockSection, items: receivingEnabled ? [stockSection.items[0], receivingItem, ...stockSection.items.slice(1)] : stockSection.items }, managementSection, qualitySection, monitoringSection]
  if (actor.role === 'Admin') sections.push({ title: 'System', items: [{ href: '/admin', label: 'Admin', icon: Settings }] })
  const mobileItems: NavItem[] = actor.role === 'Signer'
    ? signerSection.items
    : actor.role === 'SalesRep'
    ? salesRepSection.items
    : actor.role === 'Assistant'
    ? assistantManagementSection.items
    : [
        { href: '/dashboard', label: 'Home', icon: Activity },
        receivingEnabled ? receivingItem : { href: '/movements?mode=receive', label: 'Receive', icon: ArrowDownToLine },
        { href: '/movements?mode=issue', label: 'Issue', icon: ArrowUpFromLine },
        { href: '/scan', label: 'Scan', icon: QrCode },
        { href: '/inventory', label: 'Stock', icon: Boxes },
      ]

  // Admin/Staff are told about new delivery notes from sales representatives.
  const notifications = actor.role === 'Admin' || actor.role === 'Staff'

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' })
    router.replace('/login')
    router.refresh()
  }

  return (
    <div className="min-h-screen print:!block lg:grid lg:grid-cols-[272px_minmax(0,1fr)]">
      <aside className="print:hidden bg-[#123944] text-white lg:sticky lg:top-0 lg:h-screen lg:self-start lg:overflow-y-auto lg:shadow-[12px_0_36px_rgba(8,36,43,0.08)]">
        <div className="flex items-center justify-between gap-3 px-4 py-4 lg:block lg:px-5 lg:py-6">
          <div className="min-w-0">
            <p className="text-[11px] font-bold tracking-[0.2em] text-[#7ee3d8] uppercase">Chonburi Hospital</p>
            <h1 className="mt-1 text-xl leading-tight font-bold">Molecular-CBH QMS</h1>
            <p className="mt-1 truncate text-xs text-[#a8c8ce] lg:hidden">{actor.displayName} · {roleLabel(actor.role)}</p>
            <p className="mt-1 hidden text-xs text-[#a8c8ce] lg:block">Quality Management System</p>
          </div>
          <div className="flex shrink-0 items-center gap-2 lg:hidden">
            {notifications ? <NotificationBell panelId="notification-panel-mobile" receivingEnabled={Boolean(receivingEnabled)} /> : null}
            {actor.role !== 'Assistant' && !isRestrictedRole(actor.role) ? (
              <Link
                href="/my-signature"
                aria-label="ลายเซ็นของฉัน"
                title="ลายเซ็นของฉัน"
                className="inline-flex size-9 items-center justify-center rounded-md border border-white/15 bg-white/10 text-[#cce7eb] transition hover:bg-white/15 hover:text-white focus-visible:ring-2 focus-visible:ring-[#7ee3d8] focus-visible:outline-none"
              >
                <PenLine className="size-4" />
              </Link>
            ) : null}
            <button
              type="button"
              onClick={logout}
              aria-label="ออกจากระบบ / Logout"
              title="ออกจากระบบ / Logout"
              className="inline-flex size-9 items-center justify-center rounded-md border border-white/15 bg-white/10 text-[#cce7eb] transition hover:bg-white/15 hover:text-white focus-visible:ring-2 focus-visible:ring-[#7ee3d8] focus-visible:outline-none"
            >
              <LogOut className="size-4" />
            </button>
          </div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 lg:block lg:space-y-1 lg:overflow-visible lg:px-3">
          {sections.map((section) => (
            <div key={section.title} className="contents lg:block">
              <p className="hidden px-3 pt-4 pb-1 text-[10px] font-bold tracking-[0.16em] text-[#5f939b] uppercase lg:block">{section.title}</p>
              {section.items.map(({ href, label, icon: Icon }) => {
                const active = pathname === href || pathname.startsWith(`${href}/`)
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    className={`flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold transition focus-visible:ring-2 focus-visible:ring-[#7ee3d8] focus-visible:outline-none lg:w-full ${active ? 'bg-[#0b7f76] text-white' : 'text-[#b9d6dc] hover:bg-white/8 hover:text-white'}`}
                  >
                    <Icon className="size-4 shrink-0" />
                    <span className="whitespace-nowrap">{label}</span>
                  </Link>
                )
              })}
            </div>
          ))}
        </nav>
        <div className="hidden border-t border-white/10 p-4 lg:block">
          <div className="rounded-md border border-white/10 bg-white/5 p-3">
            <p className="font-bold text-white">{actor.displayName}</p>
            <p className="mt-1 text-[11px] text-[#a8c8ce]">{roleLabel(actor.role)} · E-Phis {actor.ephisId}</p>
            <div className="mt-2 flex items-center justify-between gap-2">
              <p className="inline-flex items-center gap-1 text-[10px] font-bold text-[#7ee3d8]"><ShieldCheck className="size-3" /> Linked Genomic-CBH</p>
              {notifications ? <NotificationBell panelId="notification-panel-desktop" receivingEnabled={Boolean(receivingEnabled)} /> : null}
            </div>
            {actor.role !== 'Assistant' && !isRestrictedRole(actor.role) ? (
              <Link href="/my-signature" aria-current={pathname === '/my-signature' ? 'page' : undefined} className="mt-3 flex items-center gap-2 rounded-md border border-white/10 px-2.5 py-2 text-xs font-semibold text-[#cce7eb] transition hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-[#7ee3d8] focus-visible:outline-none">
                <PenLine className="size-3.5" /> ลายเซ็นของฉัน
              </Link>
            ) : null}
          </div>
          <button onClick={logout} className="mt-3 flex w-full items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-semibold text-[#b9d6dc] hover:bg-white/8 hover:text-white">
            <LogOut className="size-4" /> ออกจากระบบ / Logout
          </button>
        </div>
      </aside>
      <main className="print:p-0 min-w-0 px-4 pt-5 pb-24 sm:px-6 lg:px-8 lg:pt-7 lg:pb-8">{children}</main>
      <nav className="print:hidden fixed right-0 bottom-0 left-0 z-40 border-t border-[#d6e2e3] bg-white/95 px-2 pt-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] shadow-[0_-14px_34px_rgba(20,64,72,0.16)] backdrop-blur lg:hidden">
        <div className={`mx-auto grid max-w-md gap-1 ${mobileItems.length === 1 ? 'grid-cols-1' : 'grid-cols-5'}`}>
          {mobileItems.map(({ href, label, icon: Icon }) => {
            const [baseHref, queryString] = href.split('?')
            const targetParams = new URLSearchParams(queryString ?? '')
            const samePath = pathname === baseHref || pathname.startsWith(`${baseHref}/`)
            const active = samePath && Array.from(targetParams).every(([key, value]) => searchParams.get(key) === value)
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-14 touch-manipulation flex-col items-center justify-center gap-1 rounded-md px-1 text-[10px] font-bold transition active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-[#0b7f76] focus-visible:outline-none ${active ? 'bg-[#e8f7f5] text-[#0b7f76]' : 'text-[#58747d] hover:bg-[#f1f7f7]'}`}
              >
                <Icon className="size-5" aria-hidden="true" />
                <span className="truncate">{label}</span>
              </Link>
            )
          })}
        </div>
      </nav>
    </div>
  )
}

