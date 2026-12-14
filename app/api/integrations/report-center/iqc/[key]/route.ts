import {reportCenterIqcHandler} from '@/lib/server/report-center-iqc'
export const runtime='nodejs'
export const dynamic='force-dynamic'
type Context={params:Promise<{key:string}>}
export async function PUT(request:Request,context:Context){return reportCenterIqcHandler(request,(await context.params).key)}
export async function GET(request:Request,context:Context){return reportCenterIqcHandler(request,(await context.params).key)}
