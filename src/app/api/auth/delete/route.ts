import { NextResponse } from 'next/server';
import { failure, isolatedAuth, limitAuth } from '@/lib/auth-guard';
import { requireAuthUser } from '@/lib/server-auth';
import { createAdminSupabase } from '@/lib/supabase/admin';

export async function DELETE(req: Request) {
  try {
    const auth = await requireAuthUser();
    if (!auth.success) return failure(auth.error,auth.status);
    const {password,confirmation} = await req.json();
    if (confirmation !== 'DELETE' || typeof password !== 'string' || !password || password.length > 256)
      return failure('Enter your current password and type DELETE.');
    const blocked = await limitAuth(req,'delete',auth.user.email);
    if (blocked) return blocked;
    const check = isolatedAuth();
    const {data,error} = await check.auth.signInWithPassword({email:auth.user.email,password});
    if (error || data.user?.id !== auth.user.id) return failure('Password verification failed.',403);
    const admin = createAdminSupabase();
    if (!admin || (await admin.auth.admin.deleteUser(auth.user.id)).error)
      return failure('Deletion failed. Please contact support.',503);
    return NextResponse.json({success:true});
  } catch { return failure('Deletion unavailable.',503); }
}
