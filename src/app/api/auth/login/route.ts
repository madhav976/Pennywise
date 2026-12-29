import { authMessage } from '@/lib/auth-requests';
import { NextResponse } from 'next/server';
import { createServerSupabase } from '@/lib/supabase/server';
import { failure, isolatedAuth, limitAuth } from '@/lib/auth-guard';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const email = String(body.email || '').trim().toLowerCase();
    if (!email || email.length > 254 || typeof body.password !== 'string' || body.password.length > 256)
      return failure('Check email and password.');
    const blocked = await limitAuth(req,'login',email);
    if (blocked) return blocked;
    const native = body.native === true;
    const client = native ? isolatedAuth() : await createServerSupabase();
    if (!client) return failure('Login unavailable.',503);
    const {data,error} = await client.auth.signInWithPassword({email,password:body.password});
    if (error?.status === 429) return failure(authMessage(error,'Please try again later.'),429);
    if (error || !data.user?.email_confirmed_at || !data.session)
      return failure('Check your credentials and confirm your email before signing in.',401);
    return NextResponse.json({success:true,session:native ? {
      access_token:data.session.access_token, refresh_token:data.session.refresh_token
    } : undefined},{headers:{'Cache-Control':'no-store'}});
  } catch {
    return failure('Login unavailable.',503);
  }
}
