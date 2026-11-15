import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies, headers } from 'next/headers';
import { isSupabaseConfigured } from './client';

/**
 * Extracts a Bearer access token from the incoming request's Authorization header,
 * if present (used by Capacitor Android API requests).
 */
export async function extractBearerToken(): Promise<string | null> {
  try {
    const headerStore = await headers();
    const authHeader =
      headerStore.get('authorization') || headerStore.get('Authorization');
    if (!authHeader) {
      return null;
    }
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    const token = match?.[1]?.trim();
    return token || null;
  } catch {
    return null;
  }
}

export async function createServerSupabase() {
  if (!isSupabaseConfigured()) {
    return null;
  }

  const cookieStore = await cookies();
  const bearerToken = await extractBearerToken();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!;

  return createServerClient(url, key, {
    ...(bearerToken
      ? {
          global: {
            headers: {
              Authorization: `Bearer ${bearerToken}`,
            },
          },
        }
      : {}),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet: Array<{ name: string; value: string; options?: any }>) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // The `setAll` method was called from a Server Component.
          // This can be ignored if you have middleware refreshing
          // user sessions.
        }
      },
    },
  });
}
