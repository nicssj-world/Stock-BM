/**
 * Signer: an approver from outside this unit (quality manager, group head).
 * Can only view EQA documents and sign the roles assigned to them, and manage
 * their own signature. Every other page and API rejects it (see lib/server/auth.ts).
 */
/**
 * SalesRep: a supplier's sales representative. Can only open confirmed purchase orders,
 * acknowledge them with their saved signature and attach delivery notes, and manage their own signature.
 */
export type BmRole = 'Admin' | 'Staff' | 'Assistant' | 'Signer' | 'SalesRep'
export type GenomicRole = 'Admin' | 'CBH-Staff'
export type StockTransactionType = 'receive' | 'issue' | 'move' | 'adjustment' | 'reversal'
export type ExpiryState = 'ok' | 'expiring' | 'expired' | 'none'

export interface BmActor {
  id: string
  ephisId: string
  displayName: string
  genomicRole: GenomicRole
  role: BmRole
}

export interface StockCategory {
  id: string
  name: string
  isActive: boolean
}

export interface StockLocation {
  id: string
  code: string
  name: string
  storageCondition: string | null
  isActive: boolean
}

export interface StockBalance {
  lotId: string
  locationId: string
  locationCode: string
  locationName: string
  onHand: number
}

export interface StockLot {
  id: string
  itemId: string
  lotNumber: string
  expiryDate: string | null
  expiryState: ExpiryState
  internalQrToken: string
  manufacturerBarcode: string | null
  createdAt: string
  totalOnHand: number
  usableOnHand: number
  balances: StockBalance[]
}

export interface StockEquipmentOption {
  id: string
  code: string
  name: string
  status: string
}

export interface StockVendorOption {
  id: string
  code: string
  name: string
  isActive: boolean
}

export interface StockItem {
  id: string
  itemCode: string
  name: string
  categoryId: string
  categoryName: string
  unit: string
  minimumStock: number
  expiryWarningDays: number
  defaultIssueQty: number | null
  storageCondition: string | null
  supplier: string | null
  catalogNo: string | null
  manufacturer: string | null
  manufacturerBarcode: string | null
  trackLot: boolean
  trackExpiry: boolean
  isHpv: boolean
  hpvSelfCollected: boolean
  hpvClinicianCollected: boolean
  equipmentIds?: string[]
  locationIds?: string[]
  vendorIds?: string[]
  isActive: boolean
  totalOnHand: number
  usableOnHand: number
  isLowStock: boolean
  lots: StockLot[]
}

export interface StockTransactionLine {
  lotId: string
  lotNumber: string
  itemId: string
  itemCode: string
  itemName: string
  unit: string
  locationId: string
  locationCode: string
  locationName: string
  quantity: number
}

export interface StockTransaction {
  id: string
  transactionType: StockTransactionType
  reference: string | null
  purpose: string | null
  note: string | null
  overrideReason: string | null
  sourceTransactionId: string | null
  reversedByTransactionId: string | null
  createdBy: string
  createdByName: string | null
  createdAt: string
  canReverse: boolean
  totalLineCount?: number
  balanceAfter?: number | null
  lines: StockTransactionLine[]
}

export interface StockWorkspace {
  categories: StockCategory[]
  locations: StockLocation[]
  equipmentOptions?: StockEquipmentOption[]
  vendorOptions?: StockVendorOption[]
  items: StockItem[]
  transactions: StockTransaction[]
  activeItemCount: number
  lowStockItemCount: number
  expiringLotCount: number
  expiredLotCount: number
  locationCount: number
}

export interface ScanCandidate {
  itemId: string
  itemCode: string
  itemName: string
  lotId?: string
  lotNumber?: string
}

export interface ScanResolution {
  kind: 'internal-lot' | 'manufacturer-barcode' | 'location' | 'ambiguous' | 'unknown'
  code: string
  itemId?: string
  itemCode?: string
  itemName?: string
  lotId?: string
  lotToken?: string
  lotNumber?: string
  locationId?: string
  locationCode?: string
  locationName?: string
  href?: string
  candidates?: ScanCandidate[]
}

// Context for the one-screen quick-issue reached by scanning a lot QR sticker.
export interface LotIssueContext {
  lotId: string
  lotToken: string
  lotNumber: string
  itemId: string
  itemCode: string
  itemName: string
  unit: string
  expiryDate: string | null
  expiryState: ExpiryState
  defaultIssueQty: number | null
  balances: StockBalance[]
  suggestedLocationId: string | null
}

export interface QuickIssueResult {
  itemCode: string
  itemName: string
  lotNumber: string
  locationCode: string
  quantity: number
  unit: string
}

export interface AdminUserRow {
  id: string
  ephisId: string
  displayName: string
  genomicRole: GenomicRole
  genomicActive: boolean
  stockRole: BmRole | null
  stockActive: boolean
  positionTitle: string | null
  createdAt: string
}

