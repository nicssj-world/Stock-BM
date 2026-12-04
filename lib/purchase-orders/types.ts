import type { PoItem, PoMetric, PoStatus } from '@/lib/purchase-orders/rules'

export type PoTemplate = { id: string; name: string; createdBy: string; updatedAt: string; itemIds: string[] }

export type PoHeader = {
  id: string
  poNumber: string | null
  status: PoStatus
  templateId: string | null
  templateName: string | null
  createdBy: string
  createdByName: string
  createdAt: string
  updatedAt: string
  confirmedAt: string | null
  usagePeriodStart: string | null
  usagePeriodEnd: string | null
  acknowledgedAt: string | null
  acknowledgedBy: string | null
  acknowledgedByName: string | null
}

export type PoDocumentHeader = PoHeader & {
  signerName: string | null
  signaturePng: string | null
  sellerSignaturePng: string | null
  orderRevision: number
}

export type PoDocumentLine = {
  id: string
  itemId: string
  displayOrder: number
  orderQuantity: number
  itemCode: string | null
  itemName: string | null
  catalogNo: string | null
  unit: string | null
  issued30d: number | null
  stockBalance: number | null
  minimumStock: number | null
}

export type PoHistoryRow = PoHeader & { itemCount: number }

export type PoEditorData = {
  items: PoItem[]
  metrics: Record<string, PoMetric>
  metricsAt: string
  templates: PoTemplate[]
}
