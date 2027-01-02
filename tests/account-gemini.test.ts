import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { auth, rpc, fetchApi } = vi.hoisted(() => ({auth: vi.fn(), rpc: vi.fn(), fetchApi: vi.fn()}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/server-auth', () => ({requireAuthUser: auth}));
vi.mock('@/lib/supabase/admin', () => ({createAdminSupabase: () => ({rpc})}));
vi.mock('@/lib/api-client', () => ({apiFetch: fetchApi}));

import { POST } from '@/app/api/ai/gemini/key/route';
import { resolveGeminiForAccount } from '@/lib/gemini-account-server';
import { requestGeminiKey } from '@/lib/gemini-account';
import { applyAndroidCorsHeaders } from '@/lib/supabase/middleware';

const secret = 'synthetic-test-value';
function send(action: string, key?: string, owner = 'a') {
  return POST(new Request('https://example.test/api/ai/gemini/key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-PennyWise-Account': owner },
    body: JSON.stringify({ action, key, userId: 'untrusted' }),
  }));
}

describe('Gemini account sync', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    auth.mockResolvedValue({success: true, user: {id: 'a'}});
  });
  afterEach(() => vi.unstubAllGlobals());

  it('denies unauthenticated use, stale sessions and unsupported read actions before the RPC', async () => {
    auth.mockResolvedValueOnce({success:false, status:401, error:'Sign in'});
    expect((await send('save',secret)).status).toBe(401);
    expect((await send('remove',undefined,'other')).status).toBe(403);
    expect((await send('read')).status).toBe(400);
    expect((await send('save','   ')).status).toBe(400);
    expect((await send('save','x'.repeat(513))).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('uses the session owner and sends only status to another device', async () => {
    rpc.mockResolvedValue({data:{status:'configured',secret}});
    const response = await send('save',secret);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(await response.json()).toEqual({status:'configured'});
    expect(rpc).toHaveBeenCalledWith('pennywise_gemini_key',expect.objectContaining({
      p_owner:'a',p_action:'save',p_key:secret,
    }));
    const status = await send('status');
    expect(await status.json()).toEqual({status:'configured'});
    expect(rpc).toHaveBeenLastCalledWith('pennywise_gemini_key',expect.objectContaining({
      p_owner:'a',p_action:'status',p_key:null,
    }));
  });

  it('tests a stored key without echoing it and does not restore a concurrently deleted key', async () => {
    rpc.mockResolvedValueOnce({data:{id:'v1',secret}}).mockResolvedValueOnce({data:{status:'changed'}});
    const upstream = vi.fn().mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch',upstream);
    const response = await send('test');
    expect(response.status).toBe(409);
    expect(await response.text()).not.toContain(secret);
    expect(upstream.mock.calls[0][1].headers['x-goog-api-key']).toBe(secret);
    expect(rpc).toHaveBeenLastCalledWith('pennywise_gemini_key', expect.objectContaining({
      p_action:'verify', p_expected_id:'v1', p_key:null,
    }));
  });

  it('leaves the existing key alone when testing a rejected replacement', async () => {
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(secret,{status:403})));
    const response = await send('test',secret);
    expect(response.status).toBe(422);
    expect(await response.text()).not.toContain(secret);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('persists a verified replacement and supports account-wide removal', async () => {
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('{}')));
    rpc.mockResolvedValueOnce({data:{status:'verified'}}).mockResolvedValueOnce({data:{status:'not_configured'}});
    expect(await (await send('test',secret)).json()).toEqual({status:'verified'});
    expect(rpc).toHaveBeenCalledWith('pennywise_gemini_key',expect.objectContaining({p_action:'save_verified'}));
    expect(await (await send('remove')).json()).toEqual({status:'not_configured'});
    expect(rpc).toHaveBeenLastCalledWith('pennywise_gemini_key',expect.objectContaining({p_action:'remove'}));
  });

  it('resolves chat and OCR keys server-side, isolating legacy headers and never falling back to a shared key', async () => {
    rpc.mockResolvedValueOnce({data:{id:'v1',secret}}).mockResolvedValueOnce({data:{status:'not_configured'}});
    const h = new Headers({'X-PennyWise-Account':'a'});
    expect((await resolveGeminiForAccount(h,'b')).apiKey).toBeNull();
    expect((await resolveGeminiForAccount(h,'a')).apiKey).toBe(secret);
    expect((await resolveGeminiForAccount(h,'a')).apiKey).toBeNull();
    expect((await resolveGeminiForAccount(new Headers({'X-Gemini-Api-Key':'old'}),'a')).apiKey).toBe('old');
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('keeps storage failures distinct from missing keys and redacts errors', async () => {
    rpc.mockResolvedValue({error:{message:secret}});
    const response = await send('status');
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain(secret);
  });

  it('supports Android preflight and key-free status requests', async () => {
    const headers = new Headers();
    applyAndroidCorsHeaders(headers,'https://localhost');
    expect(headers.get('Access-Control-Allow-Headers')).toContain('X-PennyWise-Account');
    fetchApi.mockResolvedValue(Response.json({status:'verified'}));
    expect(await requestGeminiKey('a','status')).toEqual({ok:true,status:'verified'});
    const [path,init]=fetchApi.mock.calls[0];
    expect(path).toBe('/api/ai/gemini/key');
    expect(init.headers['X-PennyWise-Account']).toBe('a');
    expect(JSON.parse(init.body)).toEqual({action:'status'});
  });
});
