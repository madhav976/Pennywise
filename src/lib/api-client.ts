import { Capacitor } from '@capacitor/core';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';

const EXPIRY_BUFFER_MS = 60_000;

/**
 * Returns true when running inside a native Capacitor container (e.g. Android).
 */
export function isCapacitorNative(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * Returns the configured remote Vercel backend origin from NEXT_PUBLIC_APP_URL,
 * normalized without trailing slashes.
 */
export function getConfiguredBackendUrl(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim() || '';
  if (!raw) return '';
  return raw.replace(/\/+$/, '');
}

/**
 * Returns the canonical application origin for auth redirects (such as password recovery).
 * - In Capacitor Android: returns NEXT_PUBLIC_APP_URL so email links point to the hosted backend.
 * - In standard Web: returns window.location.origin (or NEXT_PUBLIC_APP_URL fallback).
 */
export function getAppOrigin(): string {
  const configured = getConfiguredBackendUrl();
  if (isCapacitorNative() && configured) {
    return configured;
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return configured;
}

/**
 * Resolves an API path for the active runtime environment:
 * - Normal Web app: preserves relative `/api/...` paths.
 * - Capacitor Android app: prefixes the configured Vercel backend URL (`NEXT_PUBLIC_APP_URL`).
 */
export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;

  if (!isCapacitorNative()) {
    return normalizedPath;
  }

  const backendUrl = getConfiguredBackendUrl();
  if (!backendUrl) {
    throw new Error(
      'NEXT_PUBLIC_APP_URL is not configured. Capacitor Android builds require NEXT_PUBLIC_APP_URL pointing to the hosted Vercel backend.'
    );
  }

  return `${backendUrl}${normalizedPath}`;
}

function isNetworkRefreshFailure(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  if (!err || typeof err !== 'object') {
    return false;
  }
  const name = 'name' in err ? String((err as { name?: unknown }).name) : '';
  const message = 'message' in err ? String((err as { message?: unknown }).message) : '';
  const status = 'status' in err ? (err as { status?: unknown }).status : undefined;

  if (name === 'AuthRetryableFetchError' || name === 'TypeError' || status === 0) {
    return true;
  }
  return /failed to fetch|network|offline|load failed|timeout/i.test(message);
}

/**
 * Retrieves a valid Supabase access token for Capacitor Android requests,
 * refreshing the session automatically if it is expired or near expiration.
 */
export async function getValidAccessToken(
  forceRefresh: boolean = false
): Promise<string | null> {
  if (!isSupabaseConfigured()) {
    return null;
  }

  const supabase = createClient();
  if (!supabase) {
    return null;
  }

  try {
    if (forceRefresh) {
      const { data, error } = await supabase.auth.refreshSession();
      if (error || !data?.session?.access_token) {
        return null;
      }
      return data.session.access_token;
    }

    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

    if (!session?.access_token) {
      if (sessionError && isNetworkRefreshFailure(sessionError)) {
        throw new TypeError('Failed to fetch: unable to refresh expired session while offline');
      }
      return null;
    }

    if (session.expires_at) {
      const expiresAtMs = session.expires_at * 1000;
      const nowMs = Date.now();
      if (expiresAtMs - nowMs < EXPIRY_BUFFER_MS) {
        try {
          const { data: refreshed, error: refreshError } =
            await supabase.auth.refreshSession();
          if (refreshed?.session?.access_token) {
            return refreshed.session.access_token;
          }
          if (expiresAtMs <= nowMs) {
            if (isNetworkRefreshFailure(refreshError)) {
              throw new TypeError(
                'Failed to fetch: unable to refresh expired access token while offline'
              );
            }
            return null;
          }
        } catch (refreshEx) {
          if (expiresAtMs <= nowMs) {
            if (isNetworkRefreshFailure(refreshEx)) {
              throw new TypeError(
                'Failed to fetch: unable to refresh expired access token while offline'
              );
            }
            return null;
          }
        }
      }
    }

    return session.access_token;
  } catch (err) {
    if (err instanceof TypeError && /offline|failed to fetch/i.test(err.message)) {
      throw err;
    }
    return null;
  }
}

function isBinaryOrFormDataBody(body: BodyInit | null | undefined): boolean {
  if (!body) return false;
  if (typeof FormData !== 'undefined' && body instanceof FormData) return true;
  if (typeof Blob !== 'undefined' && body instanceof Blob) return true;
  return false;
}

/**
 * Central API client supporting both standard Web and Capacitor Android environments.
 *
 * - Normal Web Application:
 *   Uses relative `/api/...` URLs and preserves existing first-party cookie authentication.
 *
 * - Capacitor Android Application:
 *   Sends requests to the configured Vercel backend URL (`NEXT_PUBLIC_APP_URL`),
 *   attaches the authenticated Supabase `Bearer` access token, preserves JSON and
 *   multipart `FormData`/`Blob`/`File` uploads without overriding multipart boundaries,
 *   and safely retries once on expired tokens.
 */
export async function apiFetch(
  path: string,
  init?: RequestInit
): Promise<Response> {
  if (!isCapacitorNative()) {
    return fetch(path, init);
  }

  const targetUrl = resolveApiUrl(path);
  const headers = new Headers(init?.headers);

  // Never manually set or override multipart Content-Type on FormData/Blob/File bodies
  // so that the WebView automatically attaches the multipart boundary parameter.
  if (isBinaryOrFormDataBody(init?.body)) {
    const contentType = headers.get('Content-Type') || '';
    if (
      contentType.toLowerCase().startsWith('multipart/form-data') &&
      !contentType.toLowerCase().includes('boundary=')
    ) {
      headers.delete('Content-Type');
    }
  }

  const isPublicAuthEndpoint =
    path.startsWith('/api/auth/login') || path.startsWith('/api/auth/signup') ||
    path === '/api/auth/resend';

  if (!headers.has('Authorization')) {
    const token = await getValidAccessToken(false);
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  const response = await fetch(targetUrl, {
    ...init,
    headers,
  });

  // If the access token just expired, attempt a single session refresh and retry
  if (response.status === 401 && !isPublicAuthEndpoint) {
    const refreshedToken = await getValidAccessToken(true);
    if (refreshedToken) {
      headers.set('Authorization', `Bearer ${refreshedToken}`);
      return fetch(targetUrl, {
        ...init,
        headers,
      });
    }
  }

  return response;
}
