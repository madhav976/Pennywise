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

export async function requestSignup(email:string,password:string,fullName:string,currency:string) {
  const {data,error} = await isolatedAuth().auth.signUp({email,password,options:{
    data:{full_name:fullName,currency},
    emailRedirectTo:new URL('/login',process.env.NEXT_PUBLIC_APP_URL).href
  }});
  if (error && error.code !== 'user_already_exists') {
    return Response.json({success:false,error:authMessage(error,'Unable to send confirmation email.')},
      {status:error.status === 429 ? 429 : 400});
  }
  if (data?.session) return Response.json({success:false,error:'Email confirmation is disabled on this project. Contact the app owner.'},{status:503});
  return Response.json({success:true,requiresConfirmation:true});
}

export async function requestRecovery(email:string) {
  const {error} = await isolatedAuth().auth.resetPasswordForEmail(email,{
    redirectTo:new URL('/reset-password',process.env.NEXT_PUBLIC_APP_URL).href
  });
  return error ? Response.json({success:false,error:authMessage(error,'Reset email could not be sent.')},{status:error.status === 429 ? 429 : 400})
    : Response.json({success:true});
}
