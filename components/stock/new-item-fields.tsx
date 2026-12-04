'use client'

import { Field, Input, Select } from '@/components/ui'
import type { NewItemFields } from '@/lib/stock/item-import'

export const DEFAULT_NEW_ITEM: Omit<NewItemFields, 'itemCode' | 'name'> = { categoryId: '', unit: '', minimumStock: 0, expiryWarningDays: 90, trackLot: true, trackExpiry: true }

/** The Item Master fields a supplier Bill does not carry (shared by the receiving dialog and the import review). */
export function NewItemFieldsEditor({ value, onChange, categories, disabled, withIdentity = true }: {
  value: NewItemFields
  onChange: (next: NewItemFields) => void
  categories: { id: string; name: string }[]
  disabled?: boolean
  withIdentity?: boolean
}) {
  const patch = (next: Partial<NewItemFields>) => onChange({ ...value, ...next })
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {withIdentity ? <>
        <Field label="รหัสสินค้า (Item code)"><Input value={value.itemCode} maxLength={80} disabled={disabled} onChange={(event) => patch({ itemCode: event.target.value })} className="mono" /></Field>
        <Field label="ชื่อสินค้า"><Input value={value.name} maxLength={180} disabled={disabled} onChange={(event) => patch({ name: event.target.value })} /></Field>
      </> : null}
      <Field label="หมวด"><Select value={value.categoryId} disabled={disabled} onChange={(event) => patch({ categoryId: event.target.value })}><option value="">เลือกหมวด</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</Select></Field>
      <Field label="หน่วย"><Input value={value.unit} maxLength={40} disabled={disabled} placeholder="เช่น กล่อง, kit" onChange={(event) => patch({ unit: event.target.value })} /></Field>
      <Field label="ค่าขั้นต่ำ (Minimum)"><Input type="number" min="0" step="0.001" value={String(value.minimumStock)} disabled={disabled} onChange={(event) => patch({ minimumStock: Number(event.target.value) })} /></Field>
      <Field label="เตือนก่อนหมดอายุ (วัน)"><Input type="number" min="0" max="3650" step="1" value={String(value.expiryWarningDays)} disabled={disabled} onChange={(event) => patch({ expiryWarningDays: Number(event.target.value) })} /></Field>
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={value.trackLot} disabled={disabled} onChange={(event) => patch({ trackLot: event.target.checked, trackExpiry: event.target.checked ? value.trackExpiry : false })} /> ติดตาม Lot</label>
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={value.trackExpiry} disabled={disabled || !value.trackLot} onChange={(event) => patch({ trackExpiry: event.target.checked })} /> ติดตามวันหมดอายุ</label>
    </div>
  )
}
