import { NextResponse, type NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';

export async function middleware(request: NextRequest) {
  const verifiedPage = request.nextUrl.pathname === '/email-verified';
  const response = !verifiedPage ? await updateSession(request)
    : request.cookies.get('pw-confirmed')?.value === '1'
      ? NextResponse.next()
      : NextResponse.redirect(new URL('/login', request.url));
  if (verifiedPage) response.headers.set('Cache-Control','private, no-store');
  if (request.nextUrl.pathname.startsWith('/api/')) response.headers.set('Cache-Control','private, no-store');
  response.headers.set('X-Content-Type-Options','nosniff');
  response.headers.set('Referrer-Policy','no-referrer');
  response.headers.set('X-Frame-Options','DENY');
  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public files with extensions (.svg, .png, .jpg, .jpeg, .gif, .webp, .ico)
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
