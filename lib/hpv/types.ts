import type { StockWorkspace } from '@/lib/bm/types'
import type { HpvSiteSummary } from '@/lib/hpv/rules'

export type HpvBoxType = 'self_collected' | 'clinician_collected'
export type HpvSpecimenType = 'self_collected' | 'clinician_collected'
export type HpvBoxStatus = 'open' | 'full' | 'destroyed'
export type HpvDestructionState = 'none' | 'due_soon' | 'due_now'
export type HpvSampleStatus = 'stored' | 'checked_out' | 'destroyed'
export type HpvDeliveryStatus = 'pending' | 'delivered'

export interface HpvSite {
  id: string
  code: string | null
  name: string
  siteType: string
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface HpvKitDistribution {
  id: string
  siteId: string
  siteName: string
  distributedOn: string
  kitType: HpvBoxType | null
  quantity: number
  stockLotId: string
  stockLocationId: string
  stockTransactionId: string
  itemCode: string | null
  itemName: string | null
  lotNumber: string | null
  locationCode: string | null
  note: string | null
  createdByName: string | null
  createdAt: string
  isReversed: boolean
  reversalTransactionId: string | null
  reversalNote: string | null
  reversedAt: string | null
  lines: HpvKitDistributionLine[]
}

export interface HpvKitDistributionLine {
  id: string | null
  distributionId: string
  stockLotId: string
  stockLocationId: string
  itemCode: string | null
  itemName: string | null
  lotNumber: string | null
  expiryDate: string | null
  locationCode: string | null
  unit: string | null
  quantity: number
}

export interface HpvKitReturn {
  isReversed?: boolean
  reversedAt?: string | null
  reversalNote?: string | null
  id: string
  siteId: string
  siteName: string
  returnedOn: string
  quantity: number
  stockTransactionId: string
  note: string | null
  createdByName: string | null
  createdAt: string
  lines: HpvKitReturnLine[]
}

export interface HpvKitReturnLine {
  id: string
  returnId: string
  distributionId: string
  distributionLineId: string | null
  stockLotId: string
  stockLocationId: string
  itemCode: string | null
  itemName: string | null
  lotNumber: string | null
  expiryDate: string | null
  locationCode: string | null
  unit: string | null
  quantity: number
}

export interface HpvSiteReceipt {
  id: string
  siteId: string
  siteName: string
  receivedOn: string
  sampleCount: number
  selfSupplied: boolean
  note: string | null
  createdByName: string | null
  createdAt: string
}

export interface HpvSample {
  id: string
  barcode: string
  specimenType: HpvSpecimenType
  boxId: string | null
  position: number | null
  fromStorageBox: boolean
  status: HpvSampleStatus
  storedAt: string
  storedByName: string | null
  checkedOutAt: string | null
  checkedOutByName: string | null
  checkoutDestination: string | null
  checkoutNote: string | null
  deliveryStatus: HpvDeliveryStatus
  deliveryId: string | null
}

export interface HpvSampleDelivery {
  id: string
  deliveryCode: string
  destination: string | null
  receiverName: string | null
  note: string | null
  sampleCount: number
  signatureAttachmentId: string | null
  deliveredAt: string
  createdByName: string | null
  createdAt: string
}

export interface HpvStorageBox {
  id: string
  boxCode: string
  capacity: number
  status: HpvBoxStatus
  filledAt: string | null
  destroyDueAt: string | null
  destroyedAt: string | null
  createdAt: string
  updatedAt: string
  samples: HpvSample[]
}

export interface HpvWorkspace {
  sites: HpvSite[]
  summaries: HpvSiteSummary[]
  distributions: HpvKitDistribution[]
  kitReturns: HpvKitReturn[]
  receipts: HpvSiteReceipt[]
  boxes: HpvStorageBox[]
  externalSamples: HpvSample[]
  deliveries: HpvSampleDelivery[]
  stock: StockWorkspace
}

export interface HpvDeliveryDetail {
  delivery: HpvSampleDelivery
  samples: (HpvSample & { boxCode: string | null })[]
}

export interface HpvDashboard {
  storedSamples: number
  boxesDueSoon: number
  boxesDueDestruction: number
}
