import { evaluateLatest, evaluateLatestByPolicy, toStat, type AnalyteScale, type QcStatus, type WestgardRule } from './westgard'
import type { IqcSpec, AnalyteDataType } from './types'

type Stats = { meanValue: number | null; sdValue: number | null }
type Limits = Pick<IqcSpec, 'activeLimit' | 'assignedMean' | 'assignedSd' | 'labMean' | 'labSd' | 'labLockedAt'>
type Evaluation = { z: number | null; violated: WestgardRule[]; status: QcStatus }
export type Cd4HistoryPoint = { id: string; when: string; statValue: number | null; instrumentId: string | null; qualitativeValue?: string | null; isVoided?: boolean }

/** Existing CD4 assigned/lab selection, including baseline-as-unconfigured. */
export function cd4ActiveStats(spec: Limits | undefined): Stats {
  if (!spec || spec.activeLimit === 'baseline') return { meanValue: null, sdValue: null }
  if (spec.activeLimit === 'lab' && spec.labLockedAt && spec.labMean != null && spec.labSd != null) return { meanValue: spec.labMean, sdValue: spec.labSd }
  return { meanValue: spec.assignedMean, sdValue: spec.assignedSd }
}

/** Existing initial numeric CD4 evaluation. Caller owns numeric/config validation. */
export function evaluateCd4Initial(input: { numeric: number; scale: AnalyteScale; stats: Stats; prior: { stat: number; when: string }[]; rules?: WestgardRule[] }): Evaluation & { statValue: number } {
  const statValue = toStat(input.numeric, input.scale)
  const { meanValue, sdValue } = input.stats
  if (!(meanValue != null && sdValue != null && sdValue > 0)) return { statValue, z: null, violated: [], status: 'accepted' }
  const series = [...input.prior].sort((a, b) => a.when.localeCompare(b.when)).map(p => p.stat)
  series.push(statValue)
  const point = evaluateLatestByPolicy(series, meanValue, sdValue, input.rules, 'cd4-legacy')
  return { statValue, z: point.z, violated: point.violatedRules, status: point.status }
}

/** Exact existing CD4 recalculation: time+ID order, void skip, a shared series
 * across instruments with each point's instrument rules, rejected trend reset.
 * This intentionally does not "repair" or partition the legacy series.
 */
export function evaluateCd4History(input: { dataType: AnalyteDataType; expectedQualitative?: string | null; stats: Stats; points: Cd4HistoryPoint[]; rulesByInstrument: Map<string, WestgardRule[]> }): (Evaluation & { id: string })[] {
  const { meanValue, sdValue } = input.stats
  const ordered = [...input.points].sort((a, b) => a.when.localeCompare(b.when) || a.id.localeCompare(b.id))
  const acceptedSeries: number[] = [], result: (Evaluation & { id: string })[] = []
  for (const item of ordered) {
    if (item.isVoided) continue
    let z: number | null = null, violated: WestgardRule[] = [], status: QcStatus = 'accepted'
    if (input.dataType === 'qualitative') {
      const expected = input.expectedQualitative, actual = item.qualitativeValue?.trim() || null
      status = expected && actual && expected.trim().toLowerCase() !== actual.trim().toLowerCase() ? 'rejected' : 'accepted'
    } else if (item.statValue != null && meanValue != null && sdValue != null && sdValue > 0) {
      const point = evaluateLatest([...acceptedSeries, item.statValue], meanValue, sdValue, input.rulesByInstrument.get(item.instrumentId ?? ''))
      z = point.z; violated = point.violatedRules; status = point.status
      if (status !== 'rejected') acceptedSeries.push(item.statValue)
      else acceptedSeries.length = 0
    } else if (item.statValue != null) acceptedSeries.push(item.statValue)
    result.push({ id: item.id, z, violated, status })
  }
  return result
}
