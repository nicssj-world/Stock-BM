import { z } from 'zod'
import { PO_MAX_LINES, PO_MAX_QUANTITY } from '@/lib/purchase-orders/rules'

const uuid = z.string().uuid('ข้อมูลไม่ถูกต้อง · โหลดหน้าใหม่')

export const saveOrderSchema = z.object({
  id: uuid.nullable().optional(),
  clientKey: z.string().uuid('ฟอร์มหมดอายุ · โหลดหน้าใหม่แล้วลองอีกครั้ง'),
  templateId: uuid.nullable().optional(),
  confirm: z.boolean(),
  useSavedSignature: z.boolean().default(false),
  expectedRevision: z.number().int().min(0).optional(),
  lines: z.array(z.object({
    itemId: uuid,
    quantity: z.number().int('ยอดสั่งซื้อต้องเป็นจำนวนเต็ม').min(0).max(PO_MAX_QUANTITY),
  }).strict()).max(PO_MAX_LINES, `ใบสั่งซื้อมีรายการได้สูงสุด ${PO_MAX_LINES} รายการ`)
    .refine((lines) => new Set(lines.map((line) => line.itemId)).size === lines.length, 'มีรายการซ้ำในใบสั่งซื้อ · นำรายการที่ซ้ำออก'),
}).strict()

export const sellerConfirmSchema = z.object({ expectedRevision: z.number().int().min(0) }).strict()

export const saveTemplateSchema = z.object({
  id: uuid.nullable().optional(),
  name: z.string().trim().min(1, 'ตั้งชื่อ Template 1–120 ตัวอักษร').max(120, 'ตั้งชื่อ Template 1–120 ตัวอักษร'),
  itemIds: z.array(uuid).max(PO_MAX_LINES).refine((ids) => new Set(ids).size === ids.length, 'มีรายการซ้ำ · นำรายการที่ซ้ำออก'),
  expectedUpdatedAt: z.string().nullable().optional(),
}).strict()

export const idParamSchema = z.object({ id: uuid })
