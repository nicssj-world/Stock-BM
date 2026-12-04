import { beforeEach, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>
const state = vi.hoisted(() => ({ tables: {} as Record<string, Row[]>, inserted: [] as Row[] }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/server/attachments', () => ({ deleteEntityAttachments: vi.fn() }))
vi.mock('@/lib/server/audit', () => ({ writeAudit: vi.fn() }))
vi.mock('@/lib/server/portal-equipment-references', () => ({ refreshPortalEquipmentReference: vi.fn() }))
vi.mock('@/lib/supabase/select-all', () => ({ selectAll: async (query: (from: number, to: number) => unknown) => query(0, 999) }))
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => ({ from: (table: string) => {
  const filters: ((r: Row) => boolean)[] = []
  let operation = 'select', input: Row | Row[] = {}, single = false
  const query = {
    select: () => query,
    eq: (key: string, value: unknown) => { filters.push(r => r[key] === value); return query },
    in: (key: string, values: unknown[]) => { filters.push(r => values.includes(r[key])); return query },
    order: (key: string) => { if (table === 'iqc_analytes' && key === 'group_label') throw new Error('SYNTHETIC_WORKSPACE_STOP'); return query },
    range: () => query,
    maybeSingle: () => { single = true; return query }, single: () => { single = true; return query },
    insert: (value: Row | Row[]) => { operation = 'insert'; input = value; return query },
    update: (value: Row) => { operation = 'update'; input = value; return query },
    delete: () => { operation = 'delete'; return query },
    then: (resolve: (result: unknown) => unknown, reject: (error: unknown) => unknown) => Promise.resolve().then(() => {
      const rows = state.tables[table] ?? []
      let selected = rows.filter(r => filters.every(f => f(r)))
      if (operation === 'insert') {
        selected = (Array.isArray(input) ? input : [input]).map((row, i) => ({ id: `z-${i}`, ...row }))
        if (table === 'iqc_result_values') state.inserted.push(...structuredClone(selected))
        state.tables[table] = [...rows, ...selected]
      } else if (operation === 'update') selected.forEach(r => Object.assign(r, input))
      else if (operation === 'delete') state.tables[table] = rows.filter(r => !selected.includes(r))
      if (table === 'iqc_result_values') selected = selected.map(r => ({ ...r, iqc_runs: state.tables.iqc_runs.find(run => run.id === r.run_id) }))
      return { data: single ? selected[0] ?? null : selected, error: null }
    }).then(resolve, reject),
  }
  return query
} }) }))
import { createRun } from './iqc'
import type { BmActor } from '@/lib/bm/types'

beforeEach(() => {
  state.inserted = []
  state.tables = {
    iqc_analytes: [{ id: 'cd4', code: '%CD4', name: 'Synthetic CD4', data_type: 'quantitative', scale: 'linear', is_active: true }],
    iqc_instruments: [{ id: 'a', is_active: true }],
    bm_portal_equipment_links: [{ entity_id: 'a', module: 'iqc', portal_equipment_id: 'equipment' }],
    bm_portal_equipment_refs: [{ portal_equipment_id: 'equipment', status: 'Active' }],
    iqc_control_lots: [{ id: 'lot', is_active: true, lot_number: 'SYNTHETIC', control_material_id: 'material', expiry_date: null }],
    iqc_control_materials: [{ id: 'material', level: 'COE' }],
    iqc_control_specs: [{ id: 'spec', control_lot_id: 'lot', analyte_id: 'cd4', active_limit: 'assigned', assigned_mean: 100, assigned_sd: 10 }],
    iqc_control_plans: ['a', 'b'].map(instrument => ({ id: instrument, analyte_id: 'cd4', instrument_id: instrument, is_active: true, frequency: 'daily', required_levels: ['COE'], westgard_rules: ['1-2s', '2-2s'] })),
    iqc_baselines: [],
    iqc_runs: [{ id: 'r-a', instrument_id: 'a', run_datetime: '2026-01-01T00:00:00Z' }, { id: 'r-b', instrument_id: 'b', run_datetime: '2026-01-02T00:00:00Z' }],
    iqc_result_values: [{ id: 'a', run_id: 'r-a', control_lot_id: 'lot', analyte_id: 'cd4', numeric_value: 125, stat_value: 125, status: 'warning' }, { id: 'b', run_id: 'r-b', control_lot_id: 'lot', analyte_id: 'cd4', numeric_value: 125, stat_value: 125, status: 'rejected' }],
  }
})

it.each(['%CD3', '%CD4', 'AbsCD3', 'AbsCD4'])('manual createRun preserves initial/final %s evaluation and cross-instrument rejection reset', async code => {
  state.tables.iqc_analytes[0].code = code
  await expect(createRun({ instrumentId: 'a', runDatetime: '2026-01-03T00:00:00Z', values: [{ controlLotId: 'lot', analyteId: 'cd4', numericValue: 125 }] }, { id: 'synthetic-actor', role: 'Staff' } as BmActor)).rejects.toThrow('SYNTHETIC_WORKSPACE_STOP')
  expect(state.inserted).toEqual([{ id: 'z-0', run_id: 'z-0', control_lot_id: 'lot', analyte_id: 'cd4', numeric_value: 125, stat_value: 125, qualitative_value: null, z_score: 2.5, violated_rules: ['2-2s', '1-2s'], status: 'rejected', evaluation_baseline_id: null, evaluation_policy_profile: null, evaluated_at: null }])
  expect(state.tables.iqc_result_values.map(r => ({ id: r.id, z: r.z_score, rules: r.violated_rules, status: r.status }))).toEqual([
    { id: 'a', z: 2.5, rules: ['1-2s'], status: 'warning' },
    { id: 'b', z: 2.5, rules: ['2-2s', '1-2s'], status: 'rejected' },
    { id: 'z-0', z: 2.5, rules: ['1-2s'], status: 'warning' },
  ])
})
