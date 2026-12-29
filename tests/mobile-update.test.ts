import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';

const mock = vi.hoisted(()=>({
  signInWithPassword:vi.fn(),signUp:vi.fn(),resetPasswordForEmail:vi.fn(),
  getItem:vi.fn(),setItem:vi.fn(),removeItem:vi.fn(),
}));
vi.mock('@supabase/supabase-js',()=>({createClient:()=>({auth:mock})}));
vi.mock('@aparajita/capacitor-secure-storage',()=>({SecureStorage:mock}));
import {requestSignup,requestRecovery} from '../src/lib/auth-requests';
import {mobileLogin,useTestAuth} from '../src/lib/mobile-test-auth';
import {nativeSessionStorage} from '../src/lib/private-cache';

beforeEach(()=> {
  vi.resetAllMocks();
  vi.stubEnv('NEXT_PUBLIC_APP_URL','https://example.org');
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});

describe('Private Android update',()=>{
  it('keeps direct mobile auth out of the web and standard builds',()=>{
    vi.stubEnv('NEXT_PUBLIC_PENNYWISE_TEST_AUTH','0');
    expect(useTestAuth(true)).toBe(false);
    vi.stubEnv('NEXT_PUBLIC_PENNYWISE_TEST_AUTH','1');
    expect(useTestAuth(false)).toBe(false);
    expect(useTestAuth(true)).toBe(true);
  });
  it('does not issue a local session for unverified email',async()=>{
    mock.signInWithPassword.mockResolvedValue({data:{session:{},user:{}}});
    expect((await mobileLogin('a@example.org','example')).ok).toBe(false);
    expect(mock.signInWithPassword).toHaveBeenCalledTimes(1);
  });
  it('passes a confirmed session to the native storage client',async()=>{
    const session={access_token:'mock-a',refresh_token:'mock-r'};
    mock.signInWithPassword.mockResolvedValue({data:{session,user:{email_confirmed_at:'2026-01-01'}}});
    expect(await (await mobileLogin('a@example.org','example')).json()).toEqual({success:true,session});
  });
  it('requires confirmation and reports the mail quota instead of claiming success',async()=>{
    mock.signUp.mockResolvedValue({data:{session:null}});
    expect(await (await requestSignup('a@example.org','example','A','INR')).json()).toMatchObject({requiresConfirmation:true});
    mock.resetPasswordForEmail.mockResolvedValue({error:{code:'over_email_send_rate_limit'}});
    expect((await (await requestRecovery('a@example.org')).json()).error).toMatch(/limit/);
  });
  it('removes plaintext credentials only after secure migration succeeds',async()=>{
    const storage={getItem:vi.fn(()=> 'old-session'),removeItem:vi.fn()};
    vi.stubGlobal('localStorage',storage);
    mock.getItem.mockResolvedValue(null);
    mock.setItem.mockRejectedValueOnce(new Error('storage failed'));
    await expect(nativeSessionStorage.getItem('session')).rejects.toThrow();
    expect(storage.removeItem).not.toHaveBeenCalled();
    expect(await nativeSessionStorage.getItem('session')).toBe('old-session');
    expect(mock.setItem).toHaveBeenCalledWith('session','old-session');
    expect(storage.removeItem).toHaveBeenCalledWith('session');
  });
});
