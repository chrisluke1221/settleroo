// Only internal destinations known to the live router may follow a sign-in.
export function destination(query) {
  const params = new URLSearchParams(query)
  const path = params.get('redirect') || ''
  if (!path || path === '/workspace/') return '/workspace/'
  const id = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}'
  if (new RegExp('^/(dashboard|properties(/'+id+'(/tenants/'+id+')?)?|operator(/accounts/'+id+')?)$','i').test(path)) return path
  if (path !== '/pricing') return '/dashboard'
  const checkout = new URLSearchParams()
  for (const key of ['intent','plan','period']) if (params.get(key)) checkout.set(key,params.get(key))
  return path + (checkout.size ? '?' + checkout : '')
}
