import { createHash } from 'node:crypto'
import { z } from 'zod'

const uuid = z.uuid().refine(value => value === value.toLowerCase())
const assay = z.enum(['3/4/45 + Truc', '6 Color TBNK + Truc'])
const lot = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/)
const rawValue = z.string().max(128).regex(/^\d+(?:\.\d+)?$/).refine(value => {
  const numeric = Number(value)
  return value.replace('.', '').replace(/^0+|0+$/g, '').length <= 15 && Number.isFinite(numeric) && (!Number.isInteger(numeric) || Number.isSafeInteger(numeric)) && !(numeric === 0 && /[1-9]/.test(value))
})
const beads = z.string().max(32).regex(/^\d+$/).refine(value => Number.isSafeInteger(Number(value)) && Number(value) > 0)
const result = z.object({ analyteId: uuid, rawValue }).strict()
const control = z.object({ kind: z.enum(['COE', 'Low']), lotNumber: lot, controlLotId: uuid }).strict()
const trucount = z.object({ lotNumber: lot, stockLotId: uuid, beadsPerPellet: beads }).strict()
const mappedAnalyte = <T extends string>(code: T) => z.object({ analyteId: uuid, code: z.literal(code) }).strict()
const analytes = z.object({ cd3: mappedAnalyte('%CD3'), absCd3: mappedAnalyte('AbsCD3'), cd4: mappedAnalyte('%CD4'), absCd4: mappedAnalyte('AbsCD4') }).strict()

/** IQC only. No clinical sample/worklist/patient/operator/free-text fields.
 * Raw decimal text and acquisition offset are immutable payload identity.
 * This schema is not a receiver, receipt, DB authorization or activation.
 */
export const reportCenterIqcPayload = z.object({
  contract: z.literal('lrc-stock-iqc-v1'), instrumentId: uuid, assay,
  acquiredAt: z.iso.datetime({ offset: true }).refine(value => (value.match(/\.(\d+)/)?.[1]?.length ?? 0) <= 6), control, trucount,
  results: z.object({ cd3: result, absCd3: result, cd4: result, absCd4: result }).strict(),
}).strict().refine(value => new Set(Object.values(value.results).map(item => item.analyteId)).size === 4)
export type ReportCenterIqcPayload = z.infer<typeof reportCenterIqcPayload>

// Parses to the schema's fixed field order before hashing. Never hashes an
// arbitrary object's insertion order, coerces decimals, or drops unknown fields.
export function hashReportCenterIqc(input: unknown): string {
  return createHash('sha256').update(JSON.stringify(reportCenterIqcPayload.parse(input))).digest('hex')
}

export const qualification = z.object({
  instrumentId: uuid, assay, responsibleActorId: uuid,
  control: control.extend({ nativeLevel: z.string().min(1).max(80) }).strict(),
  trucount, analytes,
  requiredLevels: z.array(z.string().min(1).max(80)).max(20),
}).strict().refine(value => new Set(Object.values(value.analytes).map(item => item.analyteId)).size === 4)

/** Pure prerequisite check against explicitly supplied reviewed metadata.
 * An input-qualified result grants no access and asserts no persistence/QC pass.
 * Native active/expiry/equipment/plan freshness and machine/user authorization
 * must be rechecked by a future transactional receiver. No default mappings.
 */
export function assessReportCenterIqc(input: unknown, metadata?: unknown):
  { state: 'held'; reason: 'UNCONFIGURED' | 'MAPPING_MISMATCH' | 'REQUIRED_LEVELS' } |
  { state: 'input-qualified'; payloadHash: string } {
  const payload = reportCenterIqcPayload.parse(input)
  const checked = qualification.safeParse(metadata)
  if (!checked.success) return { state: 'held', reason: 'UNCONFIGURED' }
  const config = checked.data
  const keys = ['cd3', 'absCd3', 'cd4', 'absCd4'] as const
  if (payload.instrumentId !== config.instrumentId || payload.assay !== config.assay ||
    keys.some(key => payload.results[key].analyteId !== config.analytes[key].analyteId) ||
    payload.control.kind !== config.control.kind || payload.control.controlLotId !== config.control.controlLotId || payload.control.lotNumber !== config.control.lotNumber ||
    payload.trucount.lotNumber !== config.trucount.lotNumber || payload.trucount.stockLotId !== config.trucount.stockLotId || payload.trucount.beadsPerPellet !== config.trucount.beadsPerPellet) return { state: 'held', reason: 'MAPPING_MISMATCH' }
  // Mirror native material-level interpretation for this one acquisition only.
  // Never pair COE/Low acquisitions, synthesize a level, or relax a native plan.
  const level = config.control.nativeLevel, entered = new Set([level.trim().toLowerCase(), ...level.split('/').map(part => part.trim().toLowerCase()).filter(Boolean)])
  if (config.requiredLevels.some(required => !entered.has(required.trim().toLowerCase()))) return { state: 'held', reason: 'REQUIRED_LEVELS' }
  return { state: 'input-qualified', payloadHash: hashReportCenterIqc(payload) }
}
