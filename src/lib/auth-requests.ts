import { createClient } from '@supabase/supabase-js';

// No browser storage or cookie side effects during signup and recovery.
export function isolatedAuth() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,
    (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!,
    {auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
}

export function authMessage(error: {code?: string; status?: number}, fallback: string) {
  if (error.code === 'email_not_confirmed') return 'Please confirm your email before signing in.';
  if (error.code === 'email_address_not_authorized') return 'Email delivery to this address is unavailable. The app owner must set up a mail provider.';
  if (error.code === 'over_email_send_rate_limit') return 'The email sending limit was reached. Please try again later.';
  if (error.status === 429) return 'Too many attempts. Wait before trying again.';
  return fallback;
}

// Only use deployment configuration for email links. Request headers can be spoofed.
function emailLink(path: '/login' | '/reset-password'): string | undefined {
  const production = process.env.VERCEL_ENV === 'production';
  const domain = production && process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const candidates = [process.env.NEXT_PUBLIC_APP_URL?.trim(), domain && `https://${domain}`];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const base = new URL(candidate);
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
      if (base.username || base.password || (production && local)) continue;
      if (base.protocol !== 'https:' && !(local && base.protocol === 'http:')) continue;
      return new URL(path, base.origin).href;
    } catch {
      // Try the production domain if the configured URL is malformed.
    }
  }
}

function missingEmailLink() {
  return Response.json({
    success: false,
    error: 'The app is missing a valid address for email links. Please contact support.',
  }, {status: 503});
}

export async function requestSignup(email:string,password:string,fullName:string,currency:string) {
  const emailRedirectTo = emailLink('/login');
  if (!emailRedirectTo) return missingEmailLink();
  const {data,error} = await isolatedAuth().auth.signUp({email,password,options:{
    data:{full_name:fullName,currency},
    emailRedirectTo
  }});
  if (error && error.code !== 'user_already_exists') {
    return Response.json({success:false,error:authMessage(error,'Unable to send confirmation email.')},
      {status:error.status === 429 ? 429 : 400});
  }
  if (data?.session) return Response.json({success:false,error:'Email confirmation is disabled on this project. Contact the app owner.'},{status:503});
  return Response.json({success:true,requiresConfirmation:true});
}

export async function requestConfirmation(email: string) {
  const emailRedirectTo = emailLink('/login');
  if (!emailRedirectTo) return missingEmailLink();
  const { error } = await isolatedAuth().auth.resend({
    type: 'signup', email, options: { emailRedirectTo },
  });
  if (error?.status === 429) return Response.json({
    success: false, error: authMessage(error, 'Wait before requesting another link.'),
  }, { status: 429 });
  if (error && error.code !== 'user_not_found' && error.code !== 'email_exists') {
    return Response.json({
      success: false, error: 'Email delivery is unavailable. Try again later.',
    }, { status: 503 });
  }
  // Do not reveal whether this address is registered or already confirmed.
  return Response.json({ success: true });
}

export async function requestRecovery(email:string) {
  const redirectTo = emailLink('/reset-password');
  if (!redirectTo) return missingEmailLink();
  const {error} = await isolatedAuth().auth.resetPasswordForEmail(email,{redirectTo});
  return error ? Response.json({success:false,error:authMessage(error,'Reset email could not be sent.')},{status:error.status === 429 ? 429 : 400})
    : Response.json({success:true});
}
