import { NextResponse } from 'next/server';
import { isolatedAuth } from '@/lib/auth-requests';
import { createServerSupabase } from '@/lib/supabase/server';

export async function GET(request: Request) {
  const { origin, searchParams } = new URL(request.url);
  const type = searchParams.get('type');
  const token_hash = searchParams.get('token_hash');
  const code = searchParams.get('code');
  const redirect = (path: string) => NextResponse.redirect(new URL(path, origin), {
    status: 303,
    headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' },
  });

  if (type === 'recovery') {
    // Only password recovery needs a browser session to set a new password.
    try {
      const client = await createServerSupabase();
      if (client && (token_hash || code)) {
        const result = token_hash
          ? await client.auth.verifyOtp({ token_hash, type })
          : await client.auth.exchangeCodeForSession(code!);
        if (!result.error && result.data.session) return redirect('/reset-password');
      }
    } catch { /* Never log the URL or credentials. */ }
    return redirect('/forgot-password?expired=1');
  }

  if (token_hash && (type === 'email' || type === 'signup')) {
    try {
      // No cookie adapter: never log this browser in or replace another user's session.
      const client = isolatedAuth();
      const { data, error } = await client.auth.verifyOtp({ token_hash, type });
      if (data?.session) {
        // Even if revocation is unavailable the isolated tokens never leave this request.
        await client.auth.signOut({ scope: 'local' }).catch(() => {});
      }
      if (!error && data?.user?.email_confirmed_at) {
        const response = redirect('/email-verified');
        // Short-lived display hint only. Never used for authentication.
        response.cookies.set('pw-confirmed', '1', {
          httpOnly: true, sameSite: 'lax', secure: origin.startsWith('https:'),
          path: '/email-verified', maxAge: 600,
        });
        return response;
      }
      if ((error?.status ?? 0) >= 500) return redirect('/verify-email?retry=1');
    } catch {
      return redirect('/verify-email?retry=1');
    }
  }
  return redirect('/verify-email?expired=1');
}
