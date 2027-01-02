import { NextResponse } from 'next/server';
import { requireAuthUser } from '@/lib/server-auth';
import { changeGeminiKey, readGeminiKey } from '@/lib/gemini-account-server';
import { sanitizeServerApiKey, validateGeminiApiKeyUpstream } from '@/lib/gemini-server';

function reply(body: { status: string } | { error: string }, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

// POST keeps credentials out of URLs. The account header is a session consistency
// check, never the source of the user ID passed to the service-role RPC.
export async function POST(request: Request) {
  const auth = await requireAuthUser();
  if (!auth.success) return reply({ error: auth.error }, auth.status);
  const owner = auth.user.id;
  if (request.headers.get('X-PennyWise-Account') !== owner) {
    return reply({ error: 'Your account changed. Sign in again.' }, 403);
  }
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    return reply({ error: 'Expected a JSON request.' }, 415);
  }
  const body = await request.json().catch(() => null);
  const action = body?.action;
  try {
    if (action === 'status' || action === 'remove') {
      return reply({ status: await changeGeminiKey(owner, action) });
    }
    if (action !== 'save' && action !== 'test') {
      return reply({ error: 'Invalid key operation.' }, 400);
    }
    const testSaved = action === 'test' && body.key === undefined;
    const saved = testSaved ? await readGeminiKey(owner) : null;
    const key = testSaved ? saved?.secret : sanitizeServerApiKey(body.key);
    if (!key || !/^[!-~]{1,512}$/.test(key)) {
      return reply({ error: testSaved ? 'No saved key. Refresh Settings.' : 'Enter a valid Gemini API key.' }, 400);
    }
    if (action === 'save') return reply({ status: await changeGeminiKey(owner, 'save', key) });
    const result = await validateGeminiApiKeyUpstream(key);
    // A rejected Gemini credential is not an expired PennyWise session. Avoid
    // triggering the Android client's Supabase token refresh and request replay.
    if (!result.valid) return reply({ error: result.error }, result.status === 401 ? 422 : result.status);
    const status = saved
      ? await changeGeminiKey(owner, 'verify', undefined, saved.id)
      : await changeGeminiKey(owner, 'save_verified', key);
    if (status === 'changed') return reply({ error: 'Key changed on another device. Refresh Settings.' }, 409);
    return reply({ status });
  } catch {
    return reply({ error: 'Cannot access your saved key right now. Try again later.' }, 503);
  }
}
