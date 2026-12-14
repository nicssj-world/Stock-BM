import { describe, expect, it } from 'vitest'
import { cd4ActiveStats, evaluateCd4Initial, evaluateCd4History } from './cd4-evaluation'

const spec = { activeLimit: 'assigned' as const, assignedMean: 100, assignedSd: 10, labMean: 200, labSd: 20, labLockedAt: null as string | null }
describe('existing CD4 evaluation semantics', () => {
  it('uses assigned limits unless lab statistics are locked, and ignores baseline limits', () => {
    expect(cd4ActiveStats(spec)).toEqual({ meanValue: 100, sdValue: 10 })
    expect(cd4ActiveStats({ ...spec, activeLimit: 'lab' })).toEqual({ meanValue: 100, sdValue: 10 })
    expect(cd4ActiveStats({ ...spec, activeLimit: 'lab', labLockedAt: '2026-01-01' })).toEqual({ meanValue: 200, sdValue: 20 })
    expect(cd4ActiveStats({ ...spec, activeLimit: 'baseline' })).toEqual({ meanValue: null, sdValue: null })
    expect(cd4ActiveStats(undefined)).toEqual({ meanValue: null, sdValue: null })
  })
  it('initial evaluation sorts prior points and uses existing CD4 legacy rules', () => {
    expect(evaluateCd4Initial({ numeric: 125, scale: 'linear', stats: cd4ActiveStats(spec), prior: [{ stat: 75, when: '2026-01-02' }, { stat: 100, when: '2026-01-01' }], rules: ['R-4s', '1-2s'] })).toEqual({ statValue: 125, z: 2.5, violated: ['R-4s', '1-2s'], status: 'rejected' })
    expect(evaluateCd4Initial({ numeric: 125, scale: 'linear', stats: { meanValue: null, sdValue: null }, prior: [] })).toEqual({ statValue: 125, z: null, violated: [], status: 'accepted' })
    expect(evaluateCd4Initial({ numeric: 125, scale: 'linear', stats: { meanValue: 100, sdValue: NaN }, prior: [] })).toEqual({ statValue: 125, z: null, violated: [], status: 'accepted' })
  })
  it('history sorts time then ID, skips voids, shares series across instruments and resets after rejection', () => {
    const points = [
      { id: 'd', when: '2026-01-04', statValue: 125, instrumentId: 'b' },
      { id: 'a', when: '2026-01-01', statValue: 125, instrumentId: 'a' },
      { id: 'c', when: '2026-01-03', statValue: 125, instrumentId: 'a', isVoided: true },
      { id: 'b', when: '2026-01-01', statValue: 125, instrumentId: 'b' },
    ]
    const before = structuredClone(points)
    expect(evaluateCd4History({ dataType: 'quantitative', stats: cd4ActiveStats(spec), points, rulesByInstrument: new Map([['a', ['1-2s', '2-2s']], ['b', ['1-2s', '2-2s']]]) })).toEqual([
      { id: 'a', z: 2.5, violated: ['1-2s'], status: 'warning' },
      { id: 'b', z: 2.5, violated: ['2-2s', '1-2s'], status: 'rejected' },
      { id: 'd', z: 2.5, violated: ['1-2s'], status: 'warning' },
    ])
    expect(points).toEqual(before)
  })
  it('retains qualitative trim/case and missing-limit behavior of manual CD4 history', () => {
    expect(evaluateCd4History({ dataType: 'qualitative', expectedQualitative: ' Positive ', stats: cd4ActiveStats(spec), rulesByInstrument: new Map(), points: [
      { id: 'a', when: '', statValue: null, instrumentId: null, qualitativeValue: ' positive ' },
      { id: 'b', when: '', statValue: null, instrumentId: null, qualitativeValue: 'negative' },
    ] })).toEqual([{ id: 'a', z: null, violated: [], status: 'accepted' }, { id: 'b', z: null, violated: [], status: 'rejected' }])
  })
})
