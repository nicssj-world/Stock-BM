export function loginRedirectPath(role: string, nextPath: string | null) {
  if (role === 'Assistant') return '/hpv'
  // A Signer may only open EQA and their own signature page.
  if (role === 'Signer') return nextPath && /^\/(eqa|my-signature)(\/|$|\?)/.test(nextPath) ? nextPath : '/eqa'
  // A SalesRep may only open purchase orders and their own signature.
  if (role === 'SalesRep') return nextPath && /^\/(purchase-orders|my-signature)(\/|$|\?)/.test(nextPath) ? nextPath : '/purchase-orders/history'
  if (!nextPath || !nextPath.startsWith('/') || nextPath.startsWith('//')) return '/dashboard'
  return nextPath
}
