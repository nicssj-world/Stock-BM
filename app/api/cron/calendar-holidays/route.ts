import { syncGoogleHolidays } from '@/lib/server/calendar'
import { requireCronSecret } from '@/lib/server/cron'
import { respond } from '@/lib/server/route'

// Scheduled in vercel.json for Mondays 03:00 Asia/Bangkok (Sunday 20:00 UTC); holidays rarely change.
export async function GET(request: Request) {
  return respond(async () => {
    requireCronSecret(request)
    return syncGoogleHolidays(null)
  })
}
