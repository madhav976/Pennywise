import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mock = vi.hoisted(() => ({
  verifyOtp: vi.fn(), signOut: vi.fn(), resend: vi.fn(), server: vi.fn(),
  limit: vi.fn(), getItem: vi.fn(), removeItem: vi.fn(), setItem: vi.fn(),
}));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: mock.server }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: mock }) }));
vi.mock('@/lib/auth-guard', () => ({
  limitAuth: mock.limit,
  failure: (error: string, status = 400) => Response.json({ error }, { status }),
}));
vi.mock('@/lib/api-client', () => ({ isCapacitorNative: () => true }));
vi.mock('@aparajita/capacitor-secure-storage', () => ({ SecureStorage: mock }));
vi.mock('@/lib/supabase/middleware', () => ({ updateSession: vi.fn() }));

import { GET } from '@/app/auth/callback/route';
import { POST } from '@/app/api/auth/resend/route';
import { middleware } from '@/middleware';
import { androidLoginIntent, pendingSignup, rememberSignup, startResendDelay, secondsRemaining } from '@/lib/verification';

const origin = 'https://example.org';
const callback = (params: string) => GET(new Request(origin + '/auth/callback?' + params));
const resend = (email: string) => POST(new Request(origin + '/api/auth/resend', {
  method: 'POST', body: JSON.stringify({ email }),
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('NEXT_PUBLIC_APP_URL', origin);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('email confirmation and recovery', () => {
  it('verifies in isolation, discards only the temporary session and redirects without credentials', async () => {
    mock.verifyOtp.mockResolvedValue({ data: { user: { email_confirmed_at: 'now' }, session: { access_token: 'private' } } });
    mock.signOut.mockResolvedValue({ error: null });
    const response = await callback('type=email&token_hash=demo&next=//external.example');
    expect(mock.server).not.toHaveBeenCalled();
    expect(mock.verifyOtp).toHaveBeenCalledWith({ token_hash: 'demo', type: 'email' });
    expect(mock.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(response.headers.get('location')).toBe(origin + '/email-verified');
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.cookies.getAll().map(c => c.name)).toEqual(['pw-confirmed']);
    expect(response.cookies.get('pw-confirmed')?.httpOnly).toBe(true);
    const page = new NextRequest(origin + '/email-verified');
    expect((await middleware(page)).headers.get('location')).toBe(origin + '/login');
    page.cookies.set('pw-confirmed', '1');
    expect((await middleware(page)).status).toBe(200);
  });

  it('offers another link after an expired or repeated click', async () => {
    mock.verifyOtp.mockResolvedValue({ error: { status: 403, code: 'otp_expired' } });
    const response = await callback('type=email&token_hash=demo');
    expect(response.headers.get('location')).toBe(origin + '/verify-email?expired=1');
    expect(response.cookies.getAll()).toEqual([]);
  });

  it('distinguishes a temporary verification failure', async () => {
    mock.verifyOtp.mockRejectedValue(new Error('offline'));
    expect((await callback('type=email&token_hash=demo')).headers.get('location')).toBe(origin + '/verify-email?retry=1');
  });

  it('rejects unsupported link types without setting a user session', async () => {
    await callback('type=unknown&token_hash=demo');
    expect(mock.server).not.toHaveBeenCalled();
    expect(mock.verifyOtp).not.toHaveBeenCalled();
  });

  it('keeps recovery separate and preserves its password update session', async () => {
    mock.server.mockResolvedValue({ auth: { verifyOtp: mock.verifyOtp } });
    mock.verifyOtp.mockResolvedValueOnce({ data: { session: {} } }).mockResolvedValueOnce({ error: { status: 403 } });
    const params = 'type=recovery&token_hash=demo';
    expect((await callback(params)).headers.get('location')).toBe(origin + '/reset-password');
    expect((await callback(params)).headers.get('location')).toBe(origin + '/forgot-password?expired=1');
    expect(mock.signOut).not.toHaveBeenCalled();
  });

  it('validates and rate limits resends before reaching the provider', async () => {
    expect((await resend('bad')).status).toBe(400);
    mock.limit.mockResolvedValueOnce(new Response(null, { status: 429 }));
    expect((await resend(' Me@Example.org ')).status).toBe(429);
    expect(mock.limit).toHaveBeenCalledWith(expect.any(Request), 'signup', 'me@example.org');
    expect(mock.resend).not.toHaveBeenCalled();
  });

  it('only requests signup mail and never returns user details', async () => {
    mock.resend.mockResolvedValueOnce({ data: { user: {} } })
      .mockResolvedValueOnce({ error: { code: 'user_not_found' } })
      .mockResolvedValueOnce({ error: { status: 429 } });
    for (let i = 0; i < 2; i++) expect(await (await resend('me@example.org')).json()).toEqual({ success: true });
    expect(mock.resend).toHaveBeenCalledWith({
      type: 'signup', email: 'me@example.org', options: { emailRedirectTo: origin + '/login' },
    });
    expect((await resend('me@example.org')).status).toBe(429);
  });
});

describe('returning to the app', () => {
  it('counts real elapsed time even when the app sleeps', () => {
    vi.useFakeTimers();
    startResendDelay();
    expect(secondsRemaining()).toBe(60);
    vi.advanceTimersByTime(59999);
    expect(secondsRemaining()).toBe(1);
    vi.advanceTimersByTime(1);
    expect(secondsRemaining()).toBe(0);
  });
  it('keeps the pending address in secure storage and expires it', async () => {
    vi.useFakeTimers();
    await rememberSignup('me@example.org');
    const [key, value] = mock.setItem.mock.calls[0];
    mock.getItem.mockResolvedValue(value);
    expect(await pendingSignup()).toBe('me@example.org');
    vi.advanceTimersByTime(86400000);
    expect(await pendingSignup()).toBe('');
    expect(mock.removeItem).toHaveBeenCalledWith(key);
  });
  it('targets only PennyWise login and includes a clean web fallback', () => {
    const link = androidLoginIntent(origin + '/?token_hash=secret');
    expect(link).toContain('intent://login/#Intent;scheme=pennywise;package=com.pennywise.app;');
    expect(decodeURIComponent(link)).toContain('browser_fallback_url=' + origin + '/login;end');
    expect(link).not.toContain('secret');
  });
});
