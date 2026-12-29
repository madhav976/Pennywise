import { authMessage, isolatedAuth } from './auth-requests';

// Private 1.0.1 test builds use Supabase directly. Standard builds use the
// hosted routes. A rejected request never switches providers.
export function useTestAuth(native: boolean) {
  return native && process.env.NEXT_PUBLIC_PENNYWISE_TEST_AUTH === '1';
}

export async function mobileLogin(email: string, password: string) {
  const {data,error} = await isolatedAuth().auth.signInWithPassword({email,password});
  if (error) return Response.json({error:authMessage(error,'Check your email and password.')},{status:401});
  if (!data.session || !data.user?.email_confirmed_at)
    return Response.json({error:'Please confirm your email before signing in.'},{status:401});
  return Response.json({success:true,session:{
    access_token:data.session.access_token,refresh_token:data.session.refresh_token
  }});
}
