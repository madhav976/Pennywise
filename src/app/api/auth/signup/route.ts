import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requestSignup } from '@/lib/auth-requests';
import { failure, limitAuth } from '@/lib/auth-guard';

const SignupSchema = z.object({
  fullName: z.string().trim().min(1, 'Please enter your full name.').max(100),
  email: z.string().trim().email('Please enter a valid email address.').toLowerCase(),
  password: z.string().max(256).min(8, 'Password must be at least 8 characters.'),
  currency: z.string().regex(/^[A-Z]{3}$/).default('INR'),
});

export async function POST(req: NextRequest) {
  let stage = 'validation';
  try {
    const parsed = SignupSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return failure('Check your email, password, name and currency.');
    const {fullName,email,password,currency} = parsed.data;
    stage = 'rate limit';
    const blocked = await limitAuth(req,'signup',email);
    if (blocked) return blocked;
    stage = 'registration';
    return await requestSignup(email,password,fullName,currency);
  } catch {
    // Never log the request body or provider error, which may include credentials.
    console.error('[auth/signup] Unexpected failure during', stage);
    return failure('Unable to register. Try again later.',503);
  }
}
