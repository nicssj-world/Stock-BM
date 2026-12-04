import type { BmRole } from '@/lib/bm/types'

/**
 * Reads a bm_user_access.role value. Unknown values fall back to Staff, as before,
 * so every known role (including the restricted Signer and SalesRep) must be listed here.
 */
export function asBmRole(value: unknown): BmRole {
  if (value === 'Admin' || value === 'Assistant' || value === 'Signer' || value === 'SalesRep') return value
  return 'Staff'
}

/** Roles from outside the unit that only see what they sign or confirm. */
export function isRestrictedRole(role: BmRole) {
  return role === 'Signer' || role === 'SalesRep'
}

export function roleLabel(role: BmRole) {
  return role === 'Signer' ? 'ผู้ลงนาม' : role === 'SalesRep' ? 'ผู้แทนขาย' : role
}
