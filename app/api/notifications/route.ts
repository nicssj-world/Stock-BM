import { z } from 'zod'
import { requireStockOperator } from '@/lib/server/auth'
import { getNotificationInbox, markNotificationsRead } from '@/lib/server/notifications'
import { readJson, respond } from '@/lib/server/route'

const markSchema = z.object({ id: z.string().uuid().nullable() }).strict()

// The bell reloads this on page open and when the tab becomes visible again (no Realtime in Stock-BM).
export async function GET(request: Request) {
  return respond(async () => {
    const actor = await requireStockOperator()
    const offset = Number(new URL(request.url).searchParams.get('offset') ?? 0)
    return getNotificationInbox(actor, Number.isFinite(offset) ? offset : 0)
  })
}

// Marks one notification (or all, with id null) as read for the caller only.
export async function POST(request: Request) {
  return respond(async () => {
    const actor = await requireStockOperator()
    const { id } = await readJson(request, markSchema)
    return { changed: await markNotificationsRead(actor, id) }
  })
}
