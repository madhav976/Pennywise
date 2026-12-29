import 'server-only';
import { createHmac } from 'node:crypto';
export { isolatedAuth } from './auth-requests';
import { NextResponse } from 'next/server';
import { createAdminSupabase } from './supabase/admin';

export function failure(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status });
}

// Shared across serverless instances. Never use client-provided forwarding headers off Vercel.
export async function limitAuth(req: Request, action: 'signup'|'login'|'recovery'|'delete', email: string) {
  const admin = createAdminSupabase();
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!admin || !secret) return failure('Account service unavailable.',503);
  const ip = process.env.VERCEL === '1' && req.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim();
  const buckets: [string,number][] = [['email:'+email, action === 'login' ? 10 : 4]];
  if (ip) buckets.unshift(['ip:'+ip, action === 'login' ? 60 : 20]);
  for (const [key, maximum] of buckets) {
    const bucket = createHmac('sha256',secret).update(action+':'+key).digest('hex');
    const {data,error} = await admin.rpc('consume_auth_attempt',{bucket, maximum});
    if (error) return failure('Account service unavailable.',503);
    if (data !== true) return failure('Too many attempts. Try again in 15 minutes.',429);
  }
}
