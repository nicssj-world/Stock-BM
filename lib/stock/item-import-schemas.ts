import { z } from 'zod'

export const newItemFieldsSchema = z.object({
  itemCode: z.string().trim().min(1, 'รหัสสินค้า 1–80 ตัวอักษร').max(80),
  name: z.string().trim().min(1, 'ชื่อสินค้า 1–180 ตัวอักษร').max(180),
  categoryId: z.string().uuid('เลือกหมวดสินค้า'),
  unit: z.string().trim().min(1, 'ระบุหน่วย').max(40),
  minimumStock: z.number().min(0),
  expiryWarningDays: z.number().int().min(0).max(3650),
  trackLot: z.boolean(),
  trackExpiry: z.boolean(),
})

export const supplierItemSchema = newItemFieldsSchema.extend({
  vendorId: z.string().uuid('กรุณาเลือก Vendor'),
  rdthCode: z.string().trim().min(1).max(120),
  materialNo: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500),
}).strict()

export const applyImportSchema = z.object({
  edits: z.array(newItemFieldsSchema.extend({ rowId: z.string().uuid(), skip: z.boolean() }).strict()).max(500),
}).strict()
