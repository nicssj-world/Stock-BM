import { describe, expect, it } from 'vitest'
import { reportCenterIqcPayload, hashReportCenterIqc, assessReportCenterIqc } from './report-center-iqc-contract'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const payload = () => ({ contract: 'lrc-stock-iqc-v1', instrumentId: id(1), assay: '3/4/45 + Truc', acquiredAt: '2026-12-03T08:09:10.123+07:00', control: { kind: 'COE', lotNumber: 'SYNTHETIC133', controlLotId: id(2) }, trucount: { lotNumber: 'SYNTHETIC-T', stockLotId: id(3), beadsPerPellet: '0012345' }, results: { cd3: { analyteId: id(4), rawValue: '012.3000' }, absCd3: { analyteId: id(5), rawValue: '1234' }, cd4: { analyteId: id(6), rawValue: '4.5000' }, absCd4: { analyteId: id(7), rawValue: '56.000' } } })
const qualification = () => ({ instrumentId: id(1), assay: '3/4/45 + Truc', responsibleActorId: id(8), control: { kind: 'COE', lotNumber: 'SYNTHETIC133', controlLotId: id(2), nativeLevel: 'COE' }, trucount: { lotNumber: 'SYNTHETIC-T', stockLotId: id(3), beadsPerPellet: '0012345' }, analytes: { cd3: { analyteId: id(4), code: '%CD3' }, absCd3: { analyteId: id(5), code: 'AbsCD3' }, cd4: { analyteId: id(6), code: '%CD4' }, absCd4: { analyteId: id(7), code: 'AbsCD4' } }, requiredLevels: ['COE'] })
describe('Report Center IQC-only contract prerequisite', () => {
  it('retains all four normal raw strings, exact acquisition timestamp and beads', () => {
    expect(reportCenterIqcPayload.parse(payload())).toEqual(payload())
    expect(assessReportCenterIqc(payload())).toMatchObject({ state: 'held', reason: 'UNCONFIGURED' })
    expect(assessReportCenterIqc(payload(), qualification())).toMatchObject({ state: 'input-qualified' })
  })
  it('strictly rejects patient/free-text/unknown fields at every nesting level', () => {
    for (const value of [{ ...payload(), hn: 'SYNTHETIC-HN' }, { ...payload(), note: 'not allowed' }, { ...payload(), results: { ...payload().results, cd4ExclDualPos: { analyteId: id(9), rawValue: '3' } } }, { ...payload(), control: { ...payload().control, name: 'patient' } }, { ...payload(), results: { ...payload().results, cd4: { ...payload().results.cd4, numericValue: 4.5 } } }]) expect(reportCenterIqcPayload.safeParse(value).success).toBe(false)
  })
  it('rejects missing/duplicate/noncanonical identities, unsupported precision and guessed dates', () => {
    for (const rawValue of ['1e3', '-1', '', 'NaN', '1.2345678901234567', '9999999999999990', '0.' + '0'.repeat(330) + '1']) expect(reportCenterIqcPayload.safeParse({ ...payload(), results: { ...payload().results, cd3: { analyteId: id(4), rawValue } } }).success).toBe(false)
    expect(reportCenterIqcPayload.safeParse({ ...payload(), results: { ...payload().results, cd3: { analyteId: id(6), rawValue: '1' } } }).success).toBe(false)
    expect(reportCenterIqcPayload.safeParse({ ...payload(), acquiredAt: '2026-12-03' }).success).toBe(false)
    expect(reportCenterIqcPayload.safeParse({ ...payload(), assay: 'VL' }).success).toBe(false)
  })
  it('uses stable object-order-independent hashing while preserving raw precision as identity', () => {
    const p = payload()
    expect(hashReportCenterIqc(p)).toBe(hashReportCenterIqc({ results: p.results, acquiredAt: p.acquiredAt, control: p.control, trucount: p.trucount, assay: p.assay, instrumentId: p.instrumentId, contract: p.contract }))
    expect(hashReportCenterIqc(p)).not.toBe(hashReportCenterIqc({ ...p, results: { ...p.results, cd3: { ...p.results.cd3, rawValue: '12.3' } } }))
  })
  it('holds mismatched mappings or native required levels without pairing controls', () => {
    expect(assessReportCenterIqc(payload(), { ...qualification(), instrumentId: id(99) })).toMatchObject({ state: 'held', reason: 'MAPPING_MISMATCH' })
    expect(assessReportCenterIqc(payload(), { ...qualification(), requiredLevels: ['COE', 'Low'] })).toMatchObject({ state: 'held', reason: 'REQUIRED_LEVELS' })
    expect(assessReportCenterIqc(payload(), { ...qualification(), responsibleActorId: undefined })).toMatchObject({ state: 'held', reason: 'UNCONFIGURED' })
    expect(assessReportCenterIqc(payload(), { ...qualification(), analytes: { ...qualification().analytes, cd4: { analyteId: id(6), code: '%CD4 excl. dual pos.' } } })).toMatchObject({ state: 'held', reason: 'UNCONFIGURED' })
  })
})
