import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import {NextRequest} from 'next/server';
const fake = vi.hoisted(()=>({
  rpc:vi.fn(),signUp:vi.fn(),signInWithPassword:vi.fn(),deleteUser:vi.fn(),
  getUser:vi.fn(),from:vi.fn(), resetPasswordForEmail:vi.fn(), extract:vi.fn(),
}));
vi.mock('server-only',()=>({}));
vi.mock('@/lib/supabase/server',()=>({
  createServerSupabase:async()=>({auth:fake,from:fake.from}),
  extractBearerToken:fake.extract,
}));
vi.mock('@/lib/supabase/admin',()=>({createAdminSupabase:()=>({
  rpc:fake.rpc,auth:{admin:{deleteUser:fake.deleteUser}},
})}));
vi.mock('@supabase/supabase-js',()=>({createClient:()=>({auth:fake})}));
import { POST as signup } from '@/app/api/auth/signup/route';
import { POST as login } from '@/app/api/auth/login/route';
import { POST as recovery } from '@/app/api/auth/recovery/route';
import { DELETE as remove } from '@/app/api/auth/delete/route';
import { requireAuthUser } from '@/lib/server-auth';
import { GET as callback } from '@/app/auth/callback/route';
import { readSignupResult } from '@/lib/signup-result';

const credentials = {email:'a@example.org',password:'example-pass9',fullName:'Example'};
const request = (body:object)=>new NextRequest('https://example.org/api/auth/test',{
  method:'POST',body:JSON.stringify(body),headers:{'content-type':'application/json'},
});
const user = {id:'user-a',email:credentials.email,email_confirmed_at:'2026-01-01'};
afterEach(() => vi.unstubAllEnvs());
beforeEach(()=>{
  vi.resetAllMocks();
  vi.stubEnv('SUPABASE_SECRET_KEY','unit-test-only');
  vi.stubEnv('NEXT_PUBLIC_APP_URL','https://example.org');
  fake.rpc.mockResolvedValue({data:true});
  fake.getUser.mockResolvedValue({data:{user}});
  fake.from.mockReturnValue({select:()=>({eq:()=>({maybeSingle:async()=>({data:{currency:'INR',full_name:'A'}})})})});
});

describe('public release boundaries',()=>{
  it('rejects legacy signup success responses and unexpected sessions',async()=>{
    for (const body of [
      {success:true},
      {success:true,requiresConfirmation:false},
      {success:true,requiresConfirmation:true,session:{}},
    ]) {
      expect(await readSignupResult(Response.json(body))).toMatchObject({ok:false});
    }
  });
  it('only accepts an explicit pending email confirmation',async()=>{
    const result = await readSignupResult(Response.json({success:true,requiresConfirmation:true}));
    expect(result).toEqual({ok:true,requiresConfirmation:true});
  });
  it('requires confirmation and does not sign a new user in',async()=>{
    fake.signUp.mockResolvedValue({data:{session:null}});
    expect(await (await signup(request(credentials))).json()).toEqual({success:true,requiresConfirmation:true});
    expect(fake.signUp.mock.calls[0][0]).not.toHaveProperty('email_confirm');
    expect(fake.signUp.mock.calls[0][0].options.emailRedirectTo).toBe('https://example.org/login');
    expect(fake.signInWithPassword).not.toHaveBeenCalled();
    expect(JSON.stringify(fake.rpc.mock.calls)).not.toContain(credentials.email);
  });
  it.each([undefined, '', 'invalid url', 'javascript:alert(1)', 'http://localhost:3000'])(
    'uses the production domain when NEXT_PUBLIC_APP_URL is %s', async (configured) => {
      vi.stubEnv('NEXT_PUBLIC_APP_URL', configured);
      vi.stubEnv('VERCEL_ENV', 'production');
      vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'app.example.org');
      fake.signUp.mockResolvedValue({data:{session:null}});
      fake.resetPasswordForEmail.mockResolvedValue({error:null});
      const registration = await signup(request(credentials));
      expect(await registration.json()).toEqual({success:true,requiresConfirmation:true});
      expect(fake.signUp.mock.calls[0][0].options.emailRedirectTo).toBe('https://app.example.org/login');
      expect((await recovery(request(credentials))).ok).toBe(true);
      expect(fake.resetPasswordForEmail.mock.calls[0][1].redirectTo).toBe('https://app.example.org/reset-password');
    }
  );
  it('reports invalid JSON before calling the account service', async () => {
    const req = new NextRequest('https://example.org/api/auth/signup',{method:'POST',body:'{'});
    expect((await signup(req)).status).toBe(400);
    expect(fake.rpc).not.toHaveBeenCalled();
    expect(fake.signUp).not.toHaveBeenCalled();
  });
  it('logs only the failed stage when a provider throws', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      fake.signUp.mockRejectedValue(new Error(credentials.email));
      const response = await signup(request(credentials));
      expect(response.status).toBe(503);
      expect(JSON.stringify(logged.mock.calls)).not.toContain(credentials.email);
      expect(JSON.stringify(logged.mock.calls)).toContain('registration');
      expect(await response.text()).not.toContain(credentials.email);
    } finally {
      logged.mockRestore();
    }
  });
  it('does not trust request headers or use production links in a preview', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', undefined);
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'app.example.org');
    vi.stubEnv('VERCEL_ENV', 'preview');
    const req = request(credentials);
    req.headers.set('x-forwarded-host','untrusted.example.org');
    const response = await signup(req);
    expect(response.status).toBe(503);
    expect((await response.json()).error).toContain('email links');
    expect(fake.signUp).not.toHaveBeenCalled();
  });
  it('reports email quota errors without treating the address as verified',async()=>{
    fake.signUp.mockResolvedValue({data:{session:null},error:{code:'over_email_send_rate_limit',status:429}});
    const response=await signup(request(credentials));
    expect(response.status).toBe(429);
    expect((await readSignupResult(response))).toMatchObject({ok:false});
  });
  it('alerts on an incorrectly configured confirmation provider',async()=>{
    fake.signUp.mockResolvedValue({data:{session:{}}});
    expect((await signup(request(credentials))).status).toBe(503);
  });
  it('throttles signup, recovery and login before sending credentials',async()=>{
    fake.rpc.mockResolvedValue({data:false});
    for (const route of [signup,login,recovery]) expect((await route(request(credentials))).status).toBe(429);
    expect(fake.signUp).not.toHaveBeenCalled();
    expect(fake.signInWithPassword).not.toHaveBeenCalled();
    expect(fake.resetPasswordForEmail).not.toHaveBeenCalled();
  });
  it('fails closed when the rate limit migration is missing',async()=>{
    fake.rpc.mockResolvedValue({error:{message:'missing function'}});
    expect((await login(request(credentials))).status).toBe(503);
  });
  it('returns tokens only for an explicit native login',async()=>{
    const session={access_token:'test-access',refresh_token:'test-refresh'};
    fake.signInWithPassword.mockResolvedValue({data:{session,user}});
    expect(await (await login(request(credentials))).json()).toEqual({success:true});
    expect(await (await login(request({...credentials,native:true}))).json()).toEqual({success:true,session});
  });
  it('keeps the verified user client and rejects unconfirmed identities',async()=>{
    fake.extract.mockResolvedValue('mobile-token');
    const result = await requireAuthUser();
    expect(fake.getUser).toHaveBeenCalledWith('mobile-token');
    expect(result.success && result.supabase.from).toBe(fake.from);
    fake.getUser.mockResolvedValue({data:{user:{...user,email_confirmed_at:null}}});
    expect(await requireAuthUser()).toMatchObject({success:false,status:401});
  });
  it('requires a matching reauthentication and never accepts a target ID from the client',async()=>{
    const body={password:credentials.password,confirmation:'DELETE',id:'other'};
    expect((await remove(request({password:'example'}))).status).toBe(400);
    fake.signInWithPassword.mockResolvedValue({data:{user:{id:'other'}}});
    expect((await remove(request(body))).status).toBe(403);
    expect(fake.deleteUser).not.toHaveBeenCalled();
    fake.signInWithPassword.mockResolvedValue({data:{user}});
    fake.deleteUser.mockResolvedValue({error:null});
    expect((await remove(request(body))).status).toBe(200);
    expect(fake.deleteUser).toHaveBeenCalledWith(user.id);
  });
  it('ignores external redirect destinations',async()=>{
    const response=await callback(new Request('https://example.org/auth/callback?next=//other.example'));
    expect(new URL(response.headers.get('location')!).origin).toBe('https://example.org');
  });
});
