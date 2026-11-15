import 'server-only';
import { createServerSupabase, extractBearerToken } from './supabase/server';
import { createAdminSupabase } from './supabase/admin';

export const DEFAULT_DEV_USER_ID = '00000000-0000-4000-8000-000000000001';

export interface CurrentServerUser {
  id: string;
  email: string;
  fullName: string;
  currency: string;
  isDevUser: boolean;
}

/**
 * Resolves the authenticated user or development user identity on the server.
 * Supports:
 * 1. Standard Web cookie-based sessions (@supabase/ssr).
 * 2. Capacitor Android Bearer-token sessions verified directly via Supabase Auth.
 *
 * Ensures the user profile exists in public.profiles and returns the Supabase admin client
 * configured with service_role permissions for secure database operations.
 */
export async function getEffectiveServerUser(options?: {
  allowDevFallback?: boolean;
}): Promise<{
  user: CurrentServerUser;
  supabase: NonNullable<ReturnType<typeof createAdminSupabase>>;
} | null> {
  const adminClient = createAdminSupabase();
  if (!adminClient) {
    return null;
  }

  const bearerToken = await extractBearerToken();

  // 1. Check for real authenticated Supabase user session (Bearer token or Web cookies)
  try {
    const serverClient = await createServerSupabase();
    if (serverClient) {
      const {
        data: { user: authUser },
        error: authError,
      } = bearerToken
        ? await serverClient.auth.getUser(bearerToken)
        : await serverClient.auth.getUser();

      // If a Bearer token was explicitly supplied but failed Supabase verification,
      // reject immediately and never fall back to a development user.
      if (bearerToken && (authError || !authUser?.id)) {
        return null;
      }

      if (authUser?.id) {
        // Fetch or ensure profile in public.profiles
        const { data: profile } = await adminClient
          .from('profiles')
          .select('*')
          .eq('id', authUser.id)
          .maybeSingle();

        const fullName =
          profile?.full_name ||
          authUser.user_metadata?.full_name ||
          authUser.email?.split('@')[0] ||
          'Pennywise Member';
        const currency =
          profile?.currency ||
          authUser.user_metadata?.currency ||
          'INR';

        if (!profile) {
          await adminClient.from('profiles').upsert({
            id: authUser.id,
            email: authUser.email || null,
            full_name: fullName,
            currency: currency,
          });
        }

        return {
          user: {
            id: authUser.id,
            email: authUser.email || '',
            fullName,
            currency,
            isDevUser: false,
          },
          supabase: adminClient,
        };
      }
    } else if (bearerToken) {
      // Fallback verification via adminClient.auth.getUser(jwt) if serverClient wasn't initialized
      const {
        data: { user: tokenUser },
        error: tokenError,
      } = await adminClient.auth.getUser(bearerToken);

      if (tokenError || !tokenUser?.id) {
        return null;
      }

      const { data: profile } = await adminClient
        .from('profiles')
        .select('*')
        .eq('id', tokenUser.id)
        .maybeSingle();

      const fullName =
        profile?.full_name ||
        tokenUser.user_metadata?.full_name ||
        tokenUser.email?.split('@')[0] ||
        'Pennywise Member';
      const currency =
        profile?.currency ||
        tokenUser.user_metadata?.currency ||
        'INR';

      if (!profile) {
        await adminClient.from('profiles').upsert({
          id: tokenUser.id,
          email: tokenUser.email || null,
          full_name: fullName,
          currency: currency,
        });
      }

      return {
        user: {
          id: tokenUser.id,
          email: tokenUser.email || '',
          fullName,
          currency,
          isDevUser: false,
        },
        supabase: adminClient,
      };
    }
  } catch {
    if (bearerToken) {
      return null;
    }
    // Session read error on cookie path
  }

  // 2. In production or strict mode, never fall back to development identity
  const isProduction =
    process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
  const allowDev = options?.allowDevFallback ?? !isProduction;

  if (!allowDev) {
    return null;
  }

  // 3. Local offline development fallback
  const devUserId = process.env.PENNYWISE_DEV_USER_ID || DEFAULT_DEV_USER_ID;

  const { data: devProfile } = await adminClient
    .from('profiles')
    .select('*')
    .eq('id', devUserId)
    .maybeSingle();

  if (!devProfile) {
    await adminClient.from('profiles').upsert({
      id: devUserId,
      email: null,
      full_name: 'Pennywise Development User',
      currency: 'INR',
    });
  }

  return {
    user: {
      id: devUserId,
      email: devProfile?.email || 'dev@pennywise.local',
      fullName: devProfile?.full_name || 'Pennywise Development User',
      currency: devProfile?.currency || 'INR',
      isDevUser: true,
    },
    supabase: adminClient,
  };
}

export type AuthResult =
  | { success: true; user: CurrentServerUser; supabase: NonNullable<ReturnType<typeof createAdminSupabase>> }
  | { success: false; status: 503; error: string }
  | { success: false; status: 401; error: string };

/**
 * Requires authentication for API routes, differentiating cleanly between:
 * - 503: Database service / Supabase credentials not configured
 * - 401: Unauthenticated request in production
 */
export async function requireAuthUser(options?: {
  allowDevFallback?: boolean;
}): Promise<AuthResult> {
  const adminClient = createAdminSupabase();
  if (!adminClient) {
    return {
      success: false,
      status: 503,
      error: 'Database service is not configured on the server.',
    };
  }

  const auth = await getEffectiveServerUser(options);
  if (!auth) {
    return {
      success: false,
      status: 401,
      error: 'Unauthorized: Please sign in to access this resource.',
    };
  }

  return {
    success: true,
    user: auth.user,
    supabase: auth.supabase,
  };
}
