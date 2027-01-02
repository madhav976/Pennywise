import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

/**
 * Exact allowed origins for the Capacitor Android application.
 * Wildcard ('*') origins are strictly prohibited.
 */
export const ALLOWED_ANDROID_ORIGINS = new Set<string>([
  'https://localhost',
  'capacitor://localhost',
]);

export function applyAndroidCorsHeaders(
  headers: Headers,
  origin: string | null
): boolean {
  if (!origin || !ALLOWED_ANDROID_ORIGINS.has(origin)) {
    return false;
  }

  headers.set('Access-Control-Allow-Origin', origin);
  headers.set(
    'Access-Control-Allow-Methods',
    'GET, POST, PUT, PATCH, DELETE, OPTIONS'
  );
  headers.set(
    'Access-Control-Allow-Headers',
    'Authorization, Content-Type, Accept, X-Client-Info, X-Gemini-Api-Key, X-PennyWise-Account'
  );
  headers.set('Access-Control-Max-Age', '86400');
  headers.set('Vary', 'Origin');
  return true;
}

export async function updateSession(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  // Public pages do not need a session or a database round trip.
  if (pathname === '/' || pathname === '/install' || pathname === '/downloads/PennyWise.apk') return NextResponse.next();
  const isApiRoute = pathname.startsWith('/api/');
  const origin = request.headers.get('origin');

  if (isApiRoute && origin && !['GET','OPTIONS'].includes(request.method)
      && origin !== request.nextUrl.origin && !ALLOWED_ANDROID_ORIGINS.has(origin)) {
    return NextResponse.json({error:'Origin not allowed.'},{status:403});
  }

  // 1. Handle CORS preflight OPTIONS requests on API routes
  if (isApiRoute && request.method === 'OPTIONS') {
    const preflightResponse = new NextResponse(null, { status: 204 });
    applyAndroidCorsHeaders(preflightResponse.headers, origin);
    return preflightResponse;
  }

  let supabaseResponse = NextResponse.next({
    request,
  });

  // 2. For Bearer-authenticated API requests from Capacitor Android, attach strict CORS
  // headers and let the route handler's requireAuthUser() verify the Bearer token directly.
  const authHeader =
    request.headers.get('authorization') || request.headers.get('Authorization');
  if (isApiRoute && authHeader && /^Bearer\s+.+/i.test(authHeader)) {
    applyAndroidCorsHeaders(supabaseResponse.headers, origin);
    return supabaseResponse;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    if (isApiRoute) {
      applyAndroidCorsHeaders(supabaseResponse.headers, origin);
    }
    return supabaseResponse;
  }

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: Array<{ name: string; value: string; options?: any }>) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        supabaseResponse = NextResponse.next({
          request,
        });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  // IMPORTANT: Do not run code between createServerClient and supabase.auth.getUser()
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (isApiRoute) {
    applyAndroidCorsHeaders(supabaseResponse.headers, origin);
    return supabaseResponse;
  }

  // 4. Protected routes: /dashboard (and any nested routes)
  if (!user && pathname.startsWith('/dashboard')) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }

  // 5. Auth pages: redirect authenticated users to /dashboard
  if (user && (pathname === '/login' || pathname === '/signup')) {
    const url = request.nextUrl.clone();
    url.pathname = '/dashboard';
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}
