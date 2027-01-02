import 'server-only';
import { createAdminSupabase } from '@/lib/supabase/admin';
import { resolveRequestGeminiApiKey } from '@/lib/gemini-server';

type Operation = 'status' | 'save' | 'save_verified' | 'verify' | 'remove' | 'read';
type Status = 'configured' | 'verified' | 'not_configured' | 'changed';

// Only call after requireAuthUser. owner MUST come from the verified session.
async function run(owner: string, action: Operation, key?: string, expectedId?: string) {
  const admin = createAdminSupabase();
  if (!admin || !owner) throw new Error('Account storage unavailable');
  const { data, error } = await admin.rpc('pennywise_gemini_key', {
    p_owner: owner, p_action: action, p_key: key ?? null, p_expected_id: expectedId ?? null,
  });
  if (error || !data) throw new Error('Account storage unavailable');
  return data;
}

// Whitelist response fields. The Vault record must never be returned to the client.
export async function changeGeminiKey(owner: string, action: Exclude<Operation, 'read'>,
  key?: string, expectedId?: string): Promise<Status> {
  const { status } = await run(owner, action, key, expectedId);
  if (!['configured', 'verified', 'not_configured', 'changed'].includes(status)) {
    throw new Error('Invalid account storage response');
  }
  return status;
}

export async function readGeminiKey(owner: string): Promise<{ id: string; secret: string } | null> {
  const data = await run(owner, 'read');
  if (data.status === 'not_configured') return null;
  if (typeof data.id !== 'string' || typeof data.secret !== 'string' || !data.secret) {
    throw new Error('Invalid account storage response');
  }
  return { id: data.id, secret: data.secret };
}

export async function resolveGeminiForAccount(headers: Headers, owner: string) {
  // Installed older builds send their own device key. Never persist it implicitly.
  const account = headers.get('X-PennyWise-Account');
  if (account === null) return resolveRequestGeminiApiKey(headers, { allowServerFallback: false });
  // A cookie can change in another tab between loading the ledger and sending a request.
  if (account !== owner) return { apiKey: null, source: 'none', rejectedEmptyUserHeader: false };
  const saved = await readGeminiKey(owner);
  return { apiKey: saved?.secret ?? null, source: 'account', rejectedEmptyUserHeader: false };
}
