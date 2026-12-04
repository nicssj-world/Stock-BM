import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function proxy(request: NextRequest) {
  const response = NextResponse.next({ request })
  if (request.nextUrl.pathname === '/preview/stock1-acceptance') return response
  if (process.env.EQUIPMENT_ARCHIVE_MODE === '1'
    && /^\/equipment\/routine\/(?:qr\/)?[^/]+\/?$/.test(request.nextUrl.pathname)) return response

  const url = process.env.NEXT_PUBLIC_BM_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_BM_SUPABASE_ANON_KEY
  if (!url || !key) return NextResponse.redirect(new URL('/login', request.url))

  const supabase = createServerClient(url, key, {
    cookieOptions: { name: 'bm-stock-auth' },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet) => {
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
      },
    },
  })
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    const login = new URL('/login', request.url)
    login.searchParams.set('next', request.nextUrl.pathname)
    return NextResponse.redirect(login)
  }
  return response
}

export const config = {
  matcher: ['/dashboard/:path*', '/inventory/:path*', '/movements/:path*', '/issue/:path*', '/scan/:path*', '/reports/:path*', '/hpv/:path*', '/hiv-drt/:path*', '/hiv-alert/:path*', '/iqc/:path*', '/eqa/:path*', '/environment/:path*', '/equipment/:path*', '/lot-verification/:path*', '/instrument-comparison/:path*', '/method-verification/:path*', '/morning-talk/:path*', '/monthly-tasks/:path*', '/calendar/:path*','/admin/:path*', '/receiving/:path*', '/vendors/:path*', '/purchase-orders/:path*', '/item-import/:path*', '/my-signature/:path*', '/preview/stock1-acceptance'],
}

