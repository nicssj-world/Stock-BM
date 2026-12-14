import 'server-only'

import { getExpiryState, sortLotsFefo, isLotExpired } from '@/lib/bm/rules'
import type {
  BmActor,
  LotIssueContext,
  QuickIssueResult,
  ScanResolution,
  StockBalance,
  StockCategory,
  StockEquipmentOption,
  StockItem,
  StockLocation,
  StockLot,
  StockTransaction,
  StockTransactionLine,
  StockVendorOption,
  StockWorkspace,
} from '@/lib/bm/types'
import { writeAudit } from '@/lib/server/audit'
import { HttpError } from '@/lib/server/errors'
import { getAdminClient } from '@/lib/supabase/admin'
import { replacePortalEquipmentLinks } from '@/lib/server/portal-equipment-references'

type RecordRow = Record<string, unknown>

function fail(error: { message: string } | null, message = 'BM stock database operation failed') {
  if (error) throw new HttpError(400, error.message || message)
}

function asString(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function nullableString(value: unknown) {
  return typeof value === 'string' ? value : null
}

function clean(value: string | null | undefined) {
  return value?.trim() || null
}

function number(value: unknown) {
  return Number(value ?? 0)
}

function ids(rows: RecordRow[], key: string) {
  return [...new Set(rows.map((row) => asString(row[key])).filter(Boolean))]
}

async function getNameMap(userIds: string[]) {
  if (!userIds.length) return new Map<string, string>()
  const { data, error } = await getAdminClient().from('nipt_users').select('id,display_name').in('id', userIds)
  fail(error)
  return new Map(((data ?? []) as RecordRow[]).map((row) => [asString(row.id), asString(row.display_name)]))
}

function balanceKey(lotId: string, locationId: string) {
  return `${lotId}:${locationId}`
}

export async function getStockWorkspace(actor: BmActor, options: { includeTransactions?: boolean } = {}): Promise<StockWorkspace> {
  const admin = getAdminClient()
  const includeTransactions = options.includeTransactions ?? true
  const [
    { data: categoryData, error: categoryError },
    { data: locationData, error: locationError },
    { data: itemData, error: itemError },
    { data: lotData, error: lotError },
    { data: transactionData, error: transactionError },
    { data: balanceData, error: balanceError },
    { data: equipmentData, error: equipmentError },
    { data: vendorData, error: vendorError },
    { data: itemEquipmentLinkData, error: itemEquipmentLinkError },
    { data: itemLocationLinkData, error: itemLocationLinkError },
    { data: itemVendorLinkData, error: itemVendorLinkError },
  ] = await Promise.all([
    admin.from('bm_stock_categories').select('*').order('name'),
    admin.from('bm_stock_locations').select('*').order('code'),
    admin.from('bm_stock_items').select('*').order('item_code'),
    admin.from('bm_stock_lots').select('*').order('created_at'),
    includeTransactions
      ? admin.from('bm_stock_transactions').select('*').order('created_at', { ascending: false }).order('id', { ascending: false }).limit(500)
      : Promise.resolve({ data: [], error: null }),
    admin.from('bm_stock_lot_location_balances').select('lot_id,location_id,on_hand'),
    admin.from('bm_portal_equipment_refs').select('portal_equipment_id,lab_code,name,status').order('lab_code'),
    admin.from('bm_vendors').select('id,code,name,is_active').order('code'),
    admin.from('bm_portal_equipment_links').select('entity_id,portal_equipment_id').eq('module', 'stock'),
    admin.from('bm_stock_item_location_links').select('stock_item_id,location_id'),
    admin.from('bm_stock_item_vendors').select('stock_item_id,vendor_id'),
  ])
  fail(categoryError)
  fail(locationError)
  fail(itemError)
  fail(lotError)
  fail(transactionError)
  fail(balanceError)
  fail(equipmentError)
  fail(itemEquipmentLinkError)
  fail(itemLocationLinkError)
  // bm_stock_item_vendors is a later, optional addition (vendor mapping).
  // A page that has nothing to do with vendors should never go down just
  // because that table isn't migrated yet in some environment: degrade to
  // "no vendor links" instead of failing this whole widely-shared loader.
  const itemVendorLinkRows = itemVendorLinkError ? [] : ((itemVendorLinkData ?? []) as RecordRow[])

  const categoryRows = (categoryData ?? []) as RecordRow[]
  const locationRows = (locationData ?? []) as RecordRow[]
  const itemRows = (itemData ?? []) as RecordRow[]
  const lotRows = (lotData ?? []) as RecordRow[]
  const transactionRows = (transactionData ?? []) as RecordRow[]
  const balanceRows = (balanceData ?? []) as RecordRow[]
  const equipmentOptions: StockEquipmentOption[] = ((equipmentData ?? []) as RecordRow[]).map((row) => ({
    id: asString(row.portal_equipment_id),
    code: asString(row.lab_code),
    name: asString(row.name),
    status: asString(row.status),
  }))
  // Vendor master is an optional addition to the stock workspace in older deployments.
  const vendorOptions: StockVendorOption[] = (vendorError ? [] : ((vendorData ?? []) as RecordRow[])).map((row) => ({
    id: asString(row.id),
    code: asString(row.code),
    name: asString(row.name),
    isActive: Boolean(row.is_active),
  }))
  const equipmentIdsByItem = new Map<string, string[]>()
  for (const row of (itemEquipmentLinkData ?? []) as RecordRow[]) {
    const itemId = asString(row.entity_id)
    const equipmentId = asString(row.portal_equipment_id)
    if (!itemId || !equipmentId) continue
    equipmentIdsByItem.set(itemId, [...(equipmentIdsByItem.get(itemId) ?? []), equipmentId])
  }
  const locationIdsByItem = new Map<string, string[]>()
  for (const row of (itemLocationLinkData ?? []) as RecordRow[]) {
    const itemId = asString(row.stock_item_id)
    const locationId = asString(row.location_id)
    if (!itemId || !locationId) continue
    locationIdsByItem.set(itemId, [...(locationIdsByItem.get(itemId) ?? []), locationId])
  }
  const vendorIdsByItem = new Map<string, string[]>()
  for (const row of itemVendorLinkRows) {
    const itemId = asString(row.stock_item_id)
    const vendorId = asString(row.vendor_id)
    if (!itemId || !vendorId) continue
    vendorIdsByItem.set(itemId, [...(vendorIdsByItem.get(itemId) ?? []), vendorId])
  }
  const transactionIds = ids(transactionRows, 'id')
  // A bundle may contain many lines. Fetch all lines for the bounded set of
  // recent transactions instead of silently truncating at the API row limit.
  const transactionLineRows: RecordRow[] = []
  const linePageSize = 500
  if (transactionIds.length) {
    for (let offset = 0; ; offset += linePageSize) {
      const { data, error } = await admin.from('bm_stock_movement_lines').select('*')
        .in('transaction_id', transactionIds).order('created_at', { ascending: false })
        .order('id', { ascending: false }).range(offset, offset + linePageSize - 1)
      fail(error)
      const page = (data ?? []) as RecordRow[]
      transactionLineRows.push(...page)
      if (page.length < linePageSize) break
    }
  }
  const nameMap = await getNameMap(ids(transactionRows, 'created_by'))

  const categories: StockCategory[] = categoryRows.map((row) => ({
    id: asString(row.id),
    name: asString(row.name),
    isActive: Boolean(row.is_active),
  }))
  const categoryMap = new Map(categories.map((category) => [category.id, category.name]))

  const locations: StockLocation[] = locationRows.map((row) => ({
    id: asString(row.id),
    code: asString(row.code),
    name: asString(row.name),
    storageCondition: nullableString(row.storage_condition),
    isActive: Boolean(row.is_active),
  }))
  const locationMap = new Map(locations.map((location) => [location.id, location]))

  const lineBalance = new Map<string, number>()
  for (const balance of balanceRows) {
    const lotId = asString(balance.lot_id)
    const locationId = asString(balance.location_id)
    const key = balanceKey(lotId, locationId)
    lineBalance.set(key, number(balance.on_hand))
  }

  const itemRawMap = new Map(itemRows.map((row) => [asString(row.id), row]))
  const lotsByItem = new Map<string, StockLot[]>()
  const lotMap = new Map<string, StockLot>()
  for (const lotRow of lotRows) {
    const itemId = asString(lotRow.item_id)
    const itemRow = itemRawMap.get(itemId)
    const warningDays = Number(itemRow?.expiry_warning_days ?? 90)
    const balances: StockBalance[] = []
    for (const [key, onHand] of lineBalance) {
      const [lotId, locationId] = key.split(':')
      if (lotId !== asString(lotRow.id) || onHand === 0) continue
      const location = locationMap.get(locationId)
      if (!location) continue
      balances.push({
        lotId,
        locationId,
        locationCode: location.code,
        locationName: location.name,
        onHand,
      })
    }
    const totalOnHand = balances.reduce((sum, balance) => sum + balance.onHand, 0)
    const expiryDate = nullableString(lotRow.expiry_date)
    const expiryState = getExpiryState(expiryDate, warningDays)
    const lot: StockLot = {
      id: asString(lotRow.id),
      itemId,
      lotNumber: asString(lotRow.lot_number),
      expiryDate,
      expiryState,
      internalQrToken: asString(lotRow.internal_qr_token),
      manufacturerBarcode: nullableString(lotRow.manufacturer_barcode),
      createdAt: asString(lotRow.created_at),
      totalOnHand,
      usableOnHand: expiryState === 'expired' ? 0 : totalOnHand,
      balances: balances.sort((a, b) => a.locationCode.localeCompare(b.locationCode)),
    }
    lotMap.set(lot.id, lot)
    lotsByItem.set(itemId, [...(lotsByItem.get(itemId) ?? []), lot])
  }

  const items: StockItem[] = itemRows.map((row) => {
    const lots = sortLotsFefo(lotsByItem.get(asString(row.id)) ?? [])
    const totalOnHand = lots.reduce((sum, lot) => sum + lot.totalOnHand, 0)
    const usableOnHand = lots.reduce((sum, lot) => sum + lot.usableOnHand, 0)
    const minimumStock = number(row.minimum_stock)
    return {
      id: asString(row.id),
      itemCode: asString(row.item_code),
      name: asString(row.name),
      categoryId: asString(row.category_id),
      categoryName: categoryMap.get(asString(row.category_id)) ?? '-',
      unit: asString(row.unit),
      minimumStock,
      expiryWarningDays: Number(row.expiry_warning_days ?? 90),
      defaultIssueQty: row.default_issue_qty == null ? null : number(row.default_issue_qty),
      storageCondition: nullableString(row.storage_condition),
      supplier: nullableString(row.supplier),
      catalogNo: nullableString(row.catalog_no),
      manufacturer: nullableString(row.manufacturer),
      manufacturerBarcode: nullableString(row.manufacturer_barcode),
      trackLot: Boolean(row.track_lot),
      trackExpiry: Boolean(row.track_expiry),
      isHpv: Boolean(row.is_hpv),
      hpvSelfCollected: Boolean(row.hpv_self_collected),
      hpvClinicianCollected: Boolean(row.hpv_clinician_collected),
      equipmentIds: equipmentIdsByItem.get(asString(row.id)) ?? [],
      locationIds: locationIdsByItem.get(asString(row.id)) ?? [],
      vendorIds: vendorIdsByItem.get(asString(row.id)) ?? [],
      isActive: Boolean(row.is_active),
      totalOnHand,
      usableOnHand,
      isLowStock: Boolean(row.is_active) && usableOnHand <= minimumStock,
      lots,
    }
  })
  const itemMap = new Map(items.map((item) => [item.id, item]))
  const reversedByMap = new Map(
    transactionRows
      .filter((row) => nullableString(row.source_transaction_id))
      .map((row) => [asString(row.source_transaction_id), asString(row.id)]),
  )
  const linesByTransaction = new Map<string, StockTransactionLine[]>()
  for (const row of transactionLineRows) {
    const lot = lotMap.get(asString(row.lot_id))
    const item = itemMap.get(lot?.itemId ?? '')
    const location = locationMap.get(asString(row.location_id))
    const transactionId = asString(row.transaction_id)
    if (!lot || !item || !location) continue
    const line: StockTransactionLine = {
      lotId: lot.id,
      lotNumber: lot.lotNumber,
      itemId: item.id,
      itemCode: item.itemCode,
      itemName: item.name,
      unit: item.unit,
      locationId: location.id,
      locationCode: location.code,
      locationName: location.name,
      quantity: number(row.quantity),
    }
    linesByTransaction.set(transactionId, [...(linesByTransaction.get(transactionId) ?? []), line])
  }

  const transactions: StockTransaction[] = transactionRows.map((row) => {
    const id = asString(row.id)
    const reversedByTransactionId = reversedByMap.get(id) ?? null
    const createdBy = asString(row.created_by)
    return {
      id,
      transactionType: asString(row.transaction_type) as StockTransaction['transactionType'],
      reference: nullableString(row.reference_text),
      purpose: nullableString(row.purpose_text),
      note: nullableString(row.note),
      overrideReason: nullableString(row.override_reason),
      sourceTransactionId: nullableString(row.source_transaction_id),
      reversedByTransactionId,
      createdBy,
      createdByName: nameMap.get(createdBy) ?? null,
      createdAt: asString(row.created_at),
      canReverse: actor.role === 'Admin' && !reversedByTransactionId && !nullableString(row.source_transaction_id),
      lines: linesByTransaction.get(id) ?? [],
    }
  })

  const activeItems = items.filter((item) => item.isActive)
  const stockedLots = items.flatMap((item) => item.lots).filter((lot) => lot.totalOnHand > 0)
  return {
    categories,
    locations,
    equipmentOptions,
    vendorOptions,
    items,
    transactions,
    activeItemCount: activeItems.length,
    lowStockItemCount: activeItems.filter((item) => item.isLowStock).length,
    expiringLotCount: stockedLots.filter((lot) => lot.expiryState === 'expiring').length,
    expiredLotCount: stockedLots.filter((lot) => lot.expiryState === 'expired').length,
    locationCount: locations.filter((location) => location.isActive).length,
  }
}

async function assertAdmin(actor: BmActor) {
  if (actor.role !== 'Admin') throw new HttpError(403, 'Stock Admin permission required')
}

async function assertActiveCategory(categoryId: string) {
  const { data, error } = await getAdminClient().from('bm_stock_categories').select('id').eq('id', categoryId).eq('is_active', true).maybeSingle()
  fail(error)
  if (!data) throw new HttpError(400, 'Active BM stock category not found')
}

function assertTracking(trackLot: boolean, trackExpiry: boolean) {
  if (trackExpiry && !trackLot) throw new HttpError(400, 'Expiry tracking requires lot tracking')
}

async function replaceItemEquipmentLinks(itemId: string, equipmentIds: string[] | undefined, actor: BmActor) {
  if (equipmentIds === undefined) return
  // Stock mappings are now separate from the archived equipment registry.
  await replacePortalEquipmentLinks(actor, 'stock', itemId, equipmentIds)
}

async function replaceItemLocationLinks(itemId: string, locationIds: string[] | undefined, actor: BmActor) {
  if (locationIds === undefined) return
  const uniqueLocationIds = [...new Set(locationIds.filter(Boolean))]
  const admin = getAdminClient()
  if (uniqueLocationIds.length) {
    const { data, error } = await admin.from('bm_stock_locations').select('id').in('id', uniqueLocationIds)
    fail(error)
    const foundIds = new Set(((data ?? []) as RecordRow[]).map((row) => asString(row.id)))
    if (foundIds.size !== uniqueLocationIds.length) throw new HttpError(400, 'One or more selected locations were not found')
  }
  const { error: deleteError } = await admin.from('bm_stock_item_location_links').delete().eq('stock_item_id', itemId)
  fail(deleteError)
  if (uniqueLocationIds.length) {
    const { error: insertError } = await admin.from('bm_stock_item_location_links').insert(uniqueLocationIds.map((locationId) => ({
      stock_item_id: itemId,
      location_id: locationId,
      created_by: actor.id,
    })))
    fail(insertError)
  }
}

async function replaceItemVendorLinks(itemId: string, vendorIds: string[] | undefined, actor: BmActor) {
  if (vendorIds === undefined) return
  const uniqueVendorIds = [...new Set(vendorIds.filter(Boolean))]
  const admin = getAdminClient()
  if (uniqueVendorIds.length) {
    const { data, error } = await admin.from('bm_vendors').select('id').in('id', uniqueVendorIds)
    fail(error)
    const foundIds = new Set(((data ?? []) as RecordRow[]).map((row) => asString(row.id)))
    if (foundIds.size !== uniqueVendorIds.length) throw new HttpError(400, 'One or more selected vendors were not found')
  }
  const { error: deleteError } = await admin.from('bm_stock_item_vendors').delete().eq('stock_item_id', itemId)
  fail(deleteError)
  if (uniqueVendorIds.length) {
    const { error: insertError } = await admin.from('bm_stock_item_vendors').insert(uniqueVendorIds.map((vendorId) => ({
      stock_item_id: itemId,
      vendor_id: vendorId,
      created_by: actor.id,
    })))
    fail(insertError)
  }
}

export async function createCategory(name: string, actor: BmActor) {
  await assertAdmin(actor)
  const { data, error } = await getAdminClient()
    .from('bm_stock_categories')
    .insert({ name: name.trim(), created_by: actor.id })
    .select('id')
    .single()
  fail(error)
  await writeAudit(actor, 'category.create', 'stock-category', asString((data as RecordRow).id), { name: name.trim() })
  return getStockWorkspace(actor)
}

export async function updateCategory(id: string, input: { name?: string; isActive?: boolean }, actor: BmActor) {
  await assertAdmin(actor)
  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (input.name !== undefined) updates.name = input.name.trim()
  if (input.isActive !== undefined) updates.is_active = input.isActive
  const { error } = await getAdminClient().from('bm_stock_categories').update(updates).eq('id', id)
  fail(error)
  await writeAudit(actor, 'category.update', 'stock-category', id, input)
  return getStockWorkspace(actor)
}

export async function deleteCategory(id: string, actor: BmActor) {
  await assertAdmin(actor)
  const { error } = await getAdminClient().from('bm_stock_categories').delete().eq('id', id)
  if (error?.code === '23503') throw new HttpError(409, 'ลบ category ไม่ได้ มี item ที่ใช้ category นี้อยู่')
  fail(error)
  await writeAudit(actor, 'category.delete', 'stock-category', id, {})
  return getStockWorkspace(actor)
}

export async function createLocation(input: { code: string; name: string; storageCondition?: string | null }, actor: BmActor) {
  await assertAdmin(actor)
  const { data, error } = await getAdminClient()
    .from('bm_stock_locations')
    .insert({
      code: input.code.trim().toUpperCase(),
      name: input.name.trim(),
      storage_condition: clean(input.storageCondition),
      created_by: actor.id,
    })
    .select('id')
    .single()
  if (error?.code === '23505') throw new HttpError(409, `Location code "${input.code.trim().toUpperCase()}" มีอยู่แล้ว`)
  fail(error)
  await writeAudit(actor, 'location.create', 'stock-location', asString((data as RecordRow).id), input)
  return getStockWorkspace(actor)
}

export async function updateLocation(id: string, input: { code?: string; name?: string; storageCondition?: string | null; isActive?: boolean }, actor: BmActor) {
  await assertAdmin(actor)
  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (input.code !== undefined) updates.code = input.code.trim().toUpperCase()
  if (input.name !== undefined) updates.name = input.name.trim()
  if (input.storageCondition !== undefined) updates.storage_condition = clean(input.storageCondition)
  if (input.isActive !== undefined) updates.is_active = input.isActive
  const { error } = await getAdminClient().from('bm_stock_locations').update(updates).eq('id', id)
  if (error?.code === '23505') throw new HttpError(409, `Location code "${(input.code ?? '').trim().toUpperCase()}" มีอยู่แล้ว`)
  fail(error)
  await writeAudit(actor, 'location.update', 'stock-location', id, input)
  return getStockWorkspace(actor)
}

export async function deleteLocation(id: string, actor: BmActor) {
  await assertAdmin(actor)
  const { error } = await getAdminClient().from('bm_stock_locations').delete().eq('id', id)
  if (error?.code === '23503') throw new HttpError(409, 'ลบ location ไม่ได้ มี stock transaction ที่อ้างถึง location นี้อยู่')
  fail(error)
  await writeAudit(actor, 'location.delete', 'stock-location', id, {})
  return getStockWorkspace(actor)
}

export async function createItem(input: {
  itemCode: string
  name: string
  categoryId: string
  unit: string
  minimumStock: number
  expiryWarningDays: number
  defaultIssueQty?: number | null
  storageCondition?: string | null
  supplier?: string | null
  catalogNo?: string | null
  manufacturer?: string | null
  manufacturerBarcode?: string | null
  equipmentIds?: string[]
  locationIds?: string[]
  vendorIds?: string[]
  trackLot: boolean
  trackExpiry: boolean
  isHpv?: boolean
  hpvSelfCollected?: boolean
  hpvClinicianCollected?: boolean
}, actor: BmActor) {
  await assertAdmin(actor)
  assertTracking(input.trackLot, input.trackExpiry)
  await assertActiveCategory(input.categoryId)
  const { data, error } = await getAdminClient()
    .from('bm_stock_items')
    .insert({
      item_code: input.itemCode.trim(),
      name: input.name.trim(),
      category_id: input.categoryId,
      unit: input.unit.trim(),
      minimum_stock: input.minimumStock,
      expiry_warning_days: input.expiryWarningDays,
      default_issue_qty: input.defaultIssueQty ?? null,
      storage_condition: clean(input.storageCondition),
      supplier: clean(input.supplier),
      catalog_no: clean(input.catalogNo),
      manufacturer: clean(input.manufacturer),
      manufacturer_barcode: clean(input.manufacturerBarcode),
      track_lot: input.trackLot,
      track_expiry: input.trackExpiry,
      is_hpv: input.isHpv ?? Boolean(input.hpvSelfCollected || input.hpvClinicianCollected),
      hpv_self_collected: input.hpvSelfCollected ?? false,
      hpv_clinician_collected: input.hpvClinicianCollected ?? false,
      created_by: actor.id,
    })
    .select('id')
    .single()
  fail(error)
  await replaceItemEquipmentLinks(asString((data as RecordRow).id), input.equipmentIds, actor)
  await replaceItemLocationLinks(asString((data as RecordRow).id), input.locationIds, actor)
  await replaceItemVendorLinks(asString((data as RecordRow).id), input.vendorIds, actor)
  await writeAudit(actor, 'item.create', 'stock-item', asString((data as RecordRow).id), input)
  return getStockWorkspace(actor)
}

export async function updateItem(itemId: string, input: Partial<Parameters<typeof createItem>[0]> & { isActive?: boolean }, actor: BmActor) {
  await assertAdmin(actor)
  const { data: current, error: currentError } = await getAdminClient().from('bm_stock_items').select('*').eq('id', itemId).maybeSingle()
  fail(currentError)
  if (!current) throw new HttpError(404, 'BM stock item not found')
  const currentRow = current as RecordRow
  const trackLot = input.trackLot ?? Boolean(currentRow.track_lot)
  const trackExpiry = input.trackExpiry ?? Boolean(currentRow.track_expiry)
  assertTracking(trackLot, trackExpiry)
  if (input.categoryId) await assertActiveCategory(input.categoryId)
  if (trackLot !== Boolean(currentRow.track_lot) || trackExpiry !== Boolean(currentRow.track_expiry)) {
    const { count, error } = await getAdminClient()
      .from('bm_stock_movement_lines')
      .select('id,bm_stock_lots!inner(item_id)', { count: 'exact', head: true })
      .eq('bm_stock_lots.item_id', itemId)
    fail(error)
    if (count) throw new HttpError(409, 'Cannot change lot tracking after stock movements exist')
  }
  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (input.itemCode !== undefined) updates.item_code = input.itemCode.trim()
  if (input.name !== undefined) updates.name = input.name.trim()
  if (input.categoryId !== undefined) updates.category_id = input.categoryId
  if (input.unit !== undefined) updates.unit = input.unit.trim()
  if (input.minimumStock !== undefined) updates.minimum_stock = input.minimumStock
  if (input.expiryWarningDays !== undefined) updates.expiry_warning_days = input.expiryWarningDays
  if (input.defaultIssueQty !== undefined) updates.default_issue_qty = input.defaultIssueQty
  if (input.storageCondition !== undefined) updates.storage_condition = clean(input.storageCondition)
  if (input.supplier !== undefined) updates.supplier = clean(input.supplier)
  if (input.catalogNo !== undefined) updates.catalog_no = clean(input.catalogNo)
  if (input.manufacturer !== undefined) updates.manufacturer = clean(input.manufacturer)
  if (input.manufacturerBarcode !== undefined) updates.manufacturer_barcode = clean(input.manufacturerBarcode)
  if (input.trackLot !== undefined) updates.track_lot = input.trackLot
  if (input.trackExpiry !== undefined) updates.track_expiry = input.trackExpiry
  if (input.isHpv !== undefined || input.hpvSelfCollected !== undefined || input.hpvClinicianCollected !== undefined) {
    const hpvSelfCollected = input.hpvSelfCollected ?? Boolean(currentRow.hpv_self_collected)
    const hpvClinicianCollected = input.hpvClinicianCollected ?? Boolean(currentRow.hpv_clinician_collected)
    updates.is_hpv = input.isHpv ?? Boolean(hpvSelfCollected || hpvClinicianCollected)
    if (input.hpvSelfCollected !== undefined) updates.hpv_self_collected = input.hpvSelfCollected
    if (input.hpvClinicianCollected !== undefined) updates.hpv_clinician_collected = input.hpvClinicianCollected
  }
  if (input.isActive !== undefined) updates.is_active = input.isActive
  const { error } = await getAdminClient().from('bm_stock_items').update(updates).eq('id', itemId)
  fail(error)
  await replaceItemEquipmentLinks(itemId, input.equipmentIds, actor)
  await replaceItemLocationLinks(itemId, input.locationIds, actor)
  await replaceItemVendorLinks(itemId, input.vendorIds, actor)
  await writeAudit(actor, 'item.update', 'stock-item', itemId, input)
  return getStockWorkspace(actor)
}

export async function deleteItem(id: string, actor: BmActor) {
  await assertAdmin(actor)
  const admin = getAdminClient()
  const { data: item, error: itemError } = await admin.from('bm_stock_items').select('id,item_code,name').eq('id', id).maybeSingle()
  fail(itemError)
  if (!item) throw new HttpError(404, 'Item not found')

  const { data: lots, error: lotsError } = await admin.from('bm_stock_lots').select('id').eq('item_id', id)
  fail(lotsError)
  const lotIds = ((lots ?? []) as RecordRow[]).map((row) => asString(row.id)).filter(Boolean)

  const { count: materialCount, error: materialError } = await admin
    .from('iqc_control_materials')
    .select('id', { count: 'exact', head: true })
    .eq('stock_item_id', id)
  fail(materialError)
  if (materialCount) throw new HttpError(409, 'ลบ item ไม่ได้ เพราะถูกผูกกับ IQC control material แล้ว ให้ปิดใช้งานแทน')

  if (lotIds.length) {
    const referenced = await hasLotReferences(lotIds)
    if (referenced) {
      throw new HttpError(409, 'ลบ item ไม่ได้ เพราะมี lot ที่ถูกใช้งานใน stock/HPV/IQC/Lot verification แล้ว ให้ปิดใช้งานแทน')
    }
    const { error: lotDeleteError } = await admin.from('bm_stock_lots').delete().in('id', lotIds)
    if (lotDeleteError?.code === '23503') throw new HttpError(409, 'ลบ item ไม่ได้ เพราะมี lot ที่ถูกอ้างอิงอยู่ ให้ปิดใช้งานแทน')
    fail(lotDeleteError)
  }

  const { error } = await admin.from('bm_stock_items').delete().eq('id', id)
  if (error?.code === '23503') throw new HttpError(409, 'ลบ item ไม่ได้ มีข้อมูลอื่นอ้างถึง item นี้อยู่ ให้ปิดใช้งานแทน')
  fail(error)
  await writeAudit(actor, 'item.delete', 'stock-item', id, {})
  return getStockWorkspace(actor)
}

export async function updateStockLot(
  lotId: string,
  input: { lotNumber: string; expiryDate?: string | null; reason: string },
  actor: BmActor,
) {
  await assertAdmin(actor)
  const { error } = await getAdminClient().rpc('update_bm_stock_lot', {
    p_lot: lotId,
    p_lot_number: input.lotNumber.trim(),
    p_expiry_date: input.expiryDate || null,
    p_reason: input.reason.trim(),
    p_actor: actor.id,
  })
  if (error?.code === '23505') {
    throw new HttpError(409, 'Lot number นี้ซ้ำกับ Lot อื่นของ item เดียวกัน')
  }
  fail(error)
  return getStockWorkspace(actor)
}

async function hasAnyRows(table: string, column: string, values: string[]) {
  if (!values.length) return false
  const { count, error } = await getAdminClient()
    .from(table)
    .select('id', { count: 'exact', head: true })
    .in(column, values)
  if (error?.code === '42P01' || error?.code === '42703') return false
  fail(error)
  return Boolean(count)
}

async function hasLotReferences(lotIds: string[]) {
  const checks = await Promise.all([
    hasAnyRows('bm_stock_movement_lines', 'lot_id', lotIds),
    hasAnyRows('bm_hpv_kit_distributions', 'stock_lot_id', lotIds),
    hasAnyRows('bm_hpv_kit_distribution_lines', 'stock_lot_id', lotIds),
    hasAnyRows('iqc_control_lots', 'stock_lot_id', lotIds),
    hasAnyRows('iqc_run_consumables', 'stock_lot_id', lotIds),
    hasAnyRows('lotverif_verifications', 'new_stock_lot_id', lotIds),
    hasAnyRows('lotverif_verifications', 'old_stock_lot_id', lotIds),
  ])
  return checks.some(Boolean)
}

export async function receiveStock(input: {
  itemId: string
  lotNumber?: string | null
  expiryDate?: string | null
  quantity: number
  locationId: string
  supplier?: string | null
  reference?: string | null
  note?: string | null
  manufacturerBarcode?: string | null
}, actor: BmActor) {
  if (isLotExpired(input.expiryDate)) throw new HttpError(409, 'สินค้าหมดอายุแล้ว ไม่สามารถรับเข้าได้')
  const { data, error } = await getAdminClient().rpc('receive_bm_stock', {
    p_item: input.itemId,
    p_lot_number: clean(input.lotNumber),
    p_expiry_date: input.expiryDate || null,
    p_quantity: input.quantity,
    p_location: input.locationId,
    p_supplier_text: clean(input.supplier),
    p_reference_text: clean(input.reference),
    p_note: clean(input.note),
    p_manufacturer_barcode: clean(input.manufacturerBarcode),
    p_actor: actor.id,
  })
  fail(error)
  await writeAudit(actor, 'stock.receive', 'stock-transaction', asString(data), input)
  return getStockWorkspace(actor)
}

async function assertOperationalLot(lotId: string) {
  const { data, error } = await getAdminClient().from('bm_stock_lots').select('expiry_date,lot_number').eq('id', lotId).maybeSingle()
  fail(error)
  if (!data) throw new HttpError(404, 'ไม่พบ Lot')
  if (isLotExpired(nullableString(data.expiry_date))) throw new HttpError(409, `Lot ${asString(data.lot_number)} หมดอายุแล้ว กรุณาจัดการผ่านรายการสินค้าหมดอายุ`)
}

export async function issueStock(input: {
  lotId: string
  locationId: string
  quantity: number
  purpose?: string | null
  reference?: string | null
  note?: string | null
  overrideReason?: string | null
  expiredConfirmed: boolean
}, actor: BmActor) {
  await assertOperationalLot(input.lotId)
  const { data, error } = await getAdminClient().rpc('issue_bm_stock', {
    p_lot: input.lotId,
    p_location: input.locationId,
    p_quantity: input.quantity,
    p_purpose_text: clean(input.purpose),
    p_reference_text: clean(input.reference),
    p_note: clean(input.note),
    p_override_reason: clean(input.overrideReason),
    p_expired_confirmed: false,
    p_actor: actor.id,
  })
  fail(error)
  await writeAudit(actor, 'stock.issue', 'stock-transaction', asString(data), input)
  return getStockWorkspace(actor)
}

export async function moveStock(input: {
  lotId: string
  fromLocationId: string
  toLocationId: string
  quantity: number
  reference?: string | null
  note?: string | null
}, actor: BmActor) {
  await assertOperationalLot(input.lotId)
  const { data, error } = await getAdminClient().rpc('move_bm_stock', {
    p_lot: input.lotId,
    p_from_location: input.fromLocationId,
    p_to_location: input.toLocationId,
    p_quantity: input.quantity,
    p_reference_text: clean(input.reference),
    p_note: clean(input.note),
    p_actor: actor.id,
  })
  fail(error)
  await writeAudit(actor, 'stock.move', 'stock-transaction', asString(data), input)
  return getStockWorkspace(actor)
}

export async function adjustStock(input: { lotId: string; locationId: string; quantity: number; reference?: string | null; note: string }, actor: BmActor) {
  const { data, error } = await getAdminClient().rpc('adjust_bm_stock', {
    p_lot: input.lotId,
    p_location: input.locationId,
    p_quantity: input.quantity,
    p_reference_text: clean(input.reference),
    p_note: input.note.trim(),
    p_actor: actor.id,
  })
  fail(error)
  await writeAudit(actor, 'stock.adjust', 'stock-transaction', asString(data), input)
  return getStockWorkspace(actor)
}

export async function reverseStockTransaction(transactionId: string, reason: string, actor: BmActor, itemId?: string, locationId?: string) {
  const admin = getAdminClient()
  if(locationId){
    const {data:otherLocations,error:locationError}=await admin.from('bm_stock_movement_lines').select('id').eq('transaction_id',transactionId).neq('location_id',locationId).limit(1)
    fail(locationError)
    if(otherLocations?.length)throw new HttpError(409,'กรุณา Reverse ทั้ง Transaction จากหน้าประวัติที่ไม่กรอง Location')
  }
  if (itemId) {
    // The item ledger cannot reverse other products in an immutable bundle.
    // Check the full stored transaction, not the client-side projected lines.
    const { data: matching, error: matchingError } = await admin.from('bm_stock_movement_lines')
      .select('id,bm_stock_lots!inner(item_id)').eq('transaction_id', transactionId).eq('bm_stock_lots.item_id', itemId).limit(1)
    fail(matchingError)
    const { data: others, error: othersError } = await admin.from('bm_stock_movement_lines')
      .select('id,bm_stock_lots!inner(item_id)').eq('transaction_id', transactionId).neq('bm_stock_lots.item_id', itemId).limit(1)
    fail(othersError)
    if (!matching?.length || others?.length) throw new HttpError(409, 'ไม่สามารถ Reverse รายสินค้าใน Transaction ที่มีสินค้าอื่นร่วมด้วย กรุณาตรวจสอบที่หน้าประวัติ Transaction')
  }
  const {data:linkedReceipt,error:receiptError}=await admin.from('bm_receipts').select('id').eq('stock_transaction_id',transactionId).eq('status','confirmed').limit(1)
  fail(receiptError)
  if(linkedReceipt?.length)throw new HttpError(409,'รายการนี้เชื่อมเอกสารตรวจรับที่ยืนยันแล้ว ต้องแก้ไขผ่านกระบวนการตรวจรับเพื่อรักษาเอกสารต้นทาง')
  const {data:linkedDistribution,error:distributionError}=await admin.from('bm_hpv_kit_distributions').select('id').eq('stock_transaction_id',transactionId).limit(1)
  fail(distributionError)
  if(linkedDistribution?.length)throw new HttpError(409,'รายการจ่าย HPV ต้องยกเลิกผ่านหน้าจ่ายชุดตรวจ HPV')
  const { data, error } = await admin.rpc('reverse_bm_stock_transaction', {
    p_transaction: transactionId,
    p_reason: reason.trim(),
    p_actor: actor.id,
  })
  fail(error)
  await writeAudit(actor, 'stock.reverse', 'stock-transaction', asString(data), { sourceTransactionId: transactionId, reason: reason.trim() })
  return getStockWorkspace(actor)
}

export async function resolveScan(codeInput: string): Promise<ScanResolution> {
  const code = codeInput.trim()
  if (!code) return { kind: 'unknown', code }
  const token = extractLotToken(code)
  const locationToken = extractLocationToken(code)
  const admin = getAdminClient()

  if (locationToken) {
    const { data, error } = await admin.from('bm_stock_locations').select('*').eq('id', locationToken).maybeSingle()
    fail(error)
    if (data) {
      const row = data as RecordRow
      return {
        kind: 'location',
        code,
        locationId: asString(row.id),
        locationCode: asString(row.code),
        locationName: asString(row.name),
        href: `/inventory?locationId=${encodeURIComponent(asString(row.id))}`,
      }
    }
  }

  if (token) {
    const { data, error } = await admin.from('bm_stock_lots').select('*').eq('internal_qr_token', token).maybeSingle()
    fail(error)
    if (data) return lotResolution(data as RecordRow, code, 'internal-lot')
  }

  const { data: lot, error: lotError } = await admin.from('bm_stock_lots').select('*').eq('manufacturer_barcode', code).maybeSingle()
  fail(lotError)

  const { data: item, error: itemError } = await admin.from('bm_stock_items').select('*').eq('manufacturer_barcode', code).maybeSingle()
  fail(itemError)
  const { data: barcodeLots, error: barcodeLotError } = await admin.from('bm_stock_lot_barcodes').select('stock_lot_id').eq('barcode', code)
  if (barcodeLotError && !isMissingBarcodeTableError(barcodeLotError)) fail(barcodeLotError)
  const { data: barcodeItems, error: barcodeItemError } = await admin.from('bm_stock_item_barcodes').select('stock_item_id').eq('barcode', code)
  if (barcodeItemError && !isMissingBarcodeTableError(barcodeItemError)) fail(barcodeItemError)

  const lotIds = [...new Set([
    lot ? asString((lot as RecordRow).id) : '',
    ...((barcodeLots ?? []) as RecordRow[]).map((row) => asString(row.stock_lot_id)),
  ].filter(Boolean))]
  const { data: barcodeLotData, error: barcodeLotDataError } = lotIds.length
    ? await admin.from('bm_stock_lots').select('*').in('id', lotIds)
    : { data: [], error: null }
  fail(barcodeLotDataError)
  const lotById = new Map<string, RecordRow>()
  for (const row of [...(barcodeLotData ?? []), ...(lot ? [lot] : [])] as RecordRow[]) lotById.set(asString(row.id), row)

  const itemIds = [...new Set([
    item ? asString((item as RecordRow).id) : '',
    ...((barcodeItems ?? []) as RecordRow[]).map((row) => asString(row.stock_item_id)),
    ...[...lotById.values()].map((row) => asString(row.item_id)),
  ].filter(Boolean))]
  const { data: barcodeItemData, error: barcodeItemDataError } = itemIds.length
    ? await admin.from('bm_stock_items').select('id,item_code,name').in('id', itemIds)
    : { data: [], error: null }
  fail(barcodeItemDataError)
  const itemById = new Map<string, RecordRow>()
  for (const row of [...(barcodeItemData ?? []), ...(item ? [item] : [])] as RecordRow[]) itemById.set(asString(row.id), row)

  const lotCandidates = [...lotById.values()].map((lotRow) => {
    const itemRow = itemById.get(asString(lotRow.item_id))
    return {
      itemId: asString(itemRow?.id ?? lotRow.item_id),
      itemCode: asString(itemRow?.item_code),
      itemName: asString(itemRow?.name),
      lotId: asString(lotRow.id),
      lotNumber: asString(lotRow.lot_number),
    }
  })
  const itemCandidates = itemIds
    .filter((itemId) => !lotCandidates.some((candidate) => candidate.itemId === itemId))
    .map((itemId) => {
      const itemRow = itemById.get(itemId)
      return {
        itemId,
        itemCode: asString(itemRow?.item_code),
        itemName: asString(itemRow?.name),
      }
    })
  const candidates = [...lotCandidates, ...itemCandidates]
  if (candidates.length > 1) return { kind: 'ambiguous', code, candidates }
  if (lotCandidates.length === 1) return lotResolution(lotById.get(lotCandidates[0].lotId!)!, code, 'manufacturer-barcode')
  if (itemCandidates.length === 1) {
    const itemRow = itemById.get(itemCandidates[0].itemId)!
    return {
      kind: 'manufacturer-barcode',
      code,
      itemId: itemCandidates[0].itemId,
      itemCode: asString(itemRow.item_code),
      itemName: asString(itemRow.name),
      href: `/movements?mode=receive&itemId=${encodeURIComponent(itemCandidates[0].itemId)}`,
    }
  }

  return { kind: 'unknown', code }
}

function isMissingBarcodeTableError(error: { code?: string } | null) {
  return error?.code === '42P01' || error?.code === '42703'
}

export function extractLotToken(value: string) {
  const match = value.match(/\/(?:scan\/lot|issue)\/([A-Za-z0-9_-]+)/)
  if (match) return match[1]
  if (/^[A-Za-z0-9_-]{18,80}$/.test(value)) return value
  return null
}

export function extractLocationToken(value: string) {
  const trimmed = value.trim()
  const match = trimmed.match(/\/scan\/location\/([0-9a-fA-F-]{36})/)
  if (match) return match[1]
  const raw = trimmed.match(/^BMLOC:([0-9a-fA-F-]{36})$/i)
  if (raw) return raw[1]
  return null
}

async function lotResolution(lotRow: RecordRow, code: string, kind: ScanResolution['kind']): Promise<ScanResolution> {
  const admin = getAdminClient()
  const { data: item, error: itemError } = await admin.from('bm_stock_items').select('*').eq('id', asString(lotRow.item_id)).maybeSingle()
  fail(itemError)
  const { data: lines, error: lineError } = await admin.from('bm_stock_movement_lines').select('location_id,quantity').eq('lot_id', asString(lotRow.id))
  fail(lineError)
  const balances = new Map<string, number>()
  ;((lines ?? []) as RecordRow[]).forEach((line) => balances.set(asString(line.location_id), (balances.get(asString(line.location_id)) ?? 0) + number(line.quantity)))
  const locationId = [...balances.entries()].filter(([, qty]) => qty > 0).sort((a, b) => b[1] - a[1])[0]?.[0]
  let locationCode: string | undefined
  if (locationId) {
    const { data: location, error: locationError } = await admin.from('bm_stock_locations').select('code').eq('id', locationId).maybeSingle()
    fail(locationError)
    locationCode = asString((location as RecordRow | null)?.code)
  }
  const itemRow = (item ?? {}) as RecordRow
  return {
    kind,
    code,
    itemId: asString(itemRow.id),
    itemCode: asString(itemRow.item_code),
    itemName: asString(itemRow.name),
    lotId: asString(lotRow.id),
    lotToken: asString(lotRow.internal_qr_token),
    lotNumber: asString(lotRow.lot_number),
    locationId,
    locationCode,
    href: `/scan/lot/${encodeURIComponent(asString(lotRow.internal_qr_token))}`,
  }
}

// Context for the quick-issue screen reached by scanning a lot QR sticker.
// Reuses getStockWorkspace so balances/expiry/FEFO are computed consistently.
export async function resolveLotForIssue(token: string, actor: BmActor): Promise<LotIssueContext> {
  const trimmed = token.trim()
  if (!trimmed) throw new HttpError(404, 'Lot not found')
  const workspace = await getStockWorkspace(actor)
  const item = workspace.items.find((candidate) => candidate.lots.some((lot) => lot.internalQrToken === trimmed))
  const lot = item?.lots.find((candidate) => candidate.internalQrToken === trimmed)
  if (!item || !lot) throw new HttpError(404, 'Lot not found for this QR')
  if (isLotExpired(lot.expiryDate)) throw new HttpError(409, `Lot ${lot.lotNumber} หมดอายุแล้ว ไม่สามารถเบิกได้`)
  const balances = lot.balances.filter((balance) => balance.onHand > 0)
  const suggestedLocationId = [...balances].sort((a, b) => b.onHand - a.onHand)[0]?.locationId ?? null
  return {
    lotId: lot.id,
    lotToken: lot.internalQrToken,
    lotNumber: lot.lotNumber,
    itemId: item.id,
    itemCode: item.itemCode,
    itemName: item.name,
    unit: item.unit,
    expiryDate: lot.expiryDate,
    expiryState: lot.expiryState,
    defaultIssueQty: item.defaultIssueQty,
    balances,
    suggestedLocationId,
  }
}

// Resolve a scanned code (URL or raw token) to issue context for batch scanning.
export async function resolveIssueContext(code: string, actor: BmActor): Promise<LotIssueContext> {
  const token = extractLotToken(code)
  if (!token) throw new HttpError(404, 'Not a lot QR')
  return resolveLotForIssue(token, actor)
}

export async function quickIssueByCode(code: string, actor: BmActor): Promise<{ stock: StockWorkspace; result: QuickIssueResult }> {
  const context = await resolveIssueContext(code, actor)
  const balance = context.balances.find((item) => item.locationId === context.suggestedLocationId) ?? context.balances[0]
  if (!balance) throw new HttpError(400, 'Lot นี้ไม่มีของคงเหลือ')
  if (context.expiryState === 'expired') throw new HttpError(400, `Lot ${context.lotNumber} หมดอายุแล้ว ต้องตัดผ่านหน้า manual issue`)

  const quantity = context.defaultIssueQty ?? 1
  if (!(quantity > 0)) throw new HttpError(400, 'Default issue quantity ไม่ถูกต้อง')
  if (quantity > balance.onHand) throw new HttpError(400, `ของคงเหลือไม่พอ (${balance.onHand} ${context.unit})`)

  const stock = await issueStock({
    lotId: context.lotId,
    locationId: balance.locationId,
    quantity,
    purpose: 'QR scan issue',
    reference: 'auto-scan',
    note: null,
    overrideReason: null,
    expiredConfirmed: false,
  }, actor)

  return {
    stock,
    result: {
      itemCode: context.itemCode,
      itemName: context.itemName,
      lotNumber: context.lotNumber,
      locationCode: balance.locationCode,
      quantity,
      unit: context.unit,
    },
  }
}

export const EXPIRED_DISCARD_PURPOSE = 'ทิ้ง — หมดอายุ'

// Write off every remaining unit of an expired lot in one step: one issue
// transaction per location through the normal issue RPC, so balances, the ledger
// and the audit trail look exactly like a manual issue of expired stock.
export async function discardExpiredLot(lotId: string, input: { note?: string | null }, actor: BmActor) {
  const stock = await getStockWorkspace(actor)
  const item = stock.items.find((candidate) => candidate.lots.some((lot) => lot.id === lotId))
  const lot = item?.lots.find((candidate) => candidate.id === lotId)
  if (!item || !lot) throw new HttpError(404, 'ไม่พบ lot')
  if (lot.expiryState !== 'expired') throw new HttpError(409, `Lot ${lot.lotNumber} ยังไม่หมดอายุ`)
  const balances = lot.balances.filter((balance) => balance.onHand > 0)
  if (!balances.length) throw new HttpError(409, `Lot ${lot.lotNumber} ไม่มียอดคงเหลือแล้ว`)
  const admin = getAdminClient()
  const results: { locationCode: string; quantity: number; ok: boolean; error?: string }[] = []
  for (const balance of balances) {
    const { data, error } = await admin.rpc('issue_bm_stock', {
      p_lot: lotId,
      p_location: balance.locationId,
      p_quantity: balance.onHand,
      p_purpose_text: EXPIRED_DISCARD_PURPOSE,
      p_reference_text: null,
      p_note: clean(input.note),
      p_override_reason: 'ตัดทิ้ง lot หมดอายุ',
      p_expired_confirmed: true,
      p_actor: actor.id,
    })
    if (error) {
      results.push({ locationCode: balance.locationCode, quantity: balance.onHand, ok: false, error: error.message })
      continue
    }
    await writeAudit(actor, 'stock.discardExpired', 'stock-transaction', asString(data), {
      lotId,
      lotNumber: lot.lotNumber,
      itemCode: item.itemCode,
      locationId: balance.locationId,
      quantity: balance.onHand,
      note: clean(input.note),
    })
    results.push({ locationCode: balance.locationCode, quantity: balance.onHand, ok: true })
  }
  const failed = results.filter((result) => !result.ok)
  if (failed.length === results.length) throw new HttpError(400, failed[0]?.error || 'ตัดทิ้งไม่สำเร็จ')
  return { stock: await getStockWorkspace(actor), results }
}

// Batch issue: one ledger transaction per line (the issue RPC is per-lot). Lines are
// independent — a failure on one does not roll back others; results report per line.
export async function issueBatch(input: {
  lines: { lotId: string; locationId: string; quantity: number; expiredConfirmed?: boolean; overrideReason?: string | null }[]
  purpose?: string | null
  reference?: string | null
  note?: string | null
}, actor: BmActor): Promise<{ stock: StockWorkspace; results: { lotId: string; ok: boolean; error?: string }[] }> {
  if (!input.lines.length) throw new HttpError(400, 'No lines to issue')
  const admin = getAdminClient()
  const results: { lotId: string; ok: boolean; error?: string }[] = []
  for (const line of input.lines) {
    try {
      await assertOperationalLot(line.lotId)
      const { data, error } = await admin.rpc('issue_bm_stock', {
        p_lot: line.lotId,
        p_location: line.locationId,
        p_quantity: line.quantity,
        p_purpose_text: clean(input.purpose),
        p_reference_text: clean(input.reference),
        p_note: clean(input.note),
        p_override_reason: clean(line.overrideReason),
        p_expired_confirmed: false,
        p_actor: actor.id,
      })
      if (error) throw new Error(error.message)
      await writeAudit(actor, 'stock.issue', 'stock-transaction', asString(data), { ...line, purpose: clean(input.purpose), batch: true })
      results.push({ lotId: line.lotId, ok: true })
    } catch (lineError) {
      results.push({ lotId: line.lotId, ok: false, error: lineError instanceof Error ? lineError.message : 'failed' })
    }
  }
  return { stock: await getStockWorkspace(actor), results }
}

