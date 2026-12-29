import { requestRecovery } from '@/lib/auth-requests';
import { failure, limitAuth } from '@/lib/auth-guard';
import { z } from 'zod';

export async function POST(req: Request) {
  try {
    const parsed = z.string().trim().email().max(254).toLowerCase().safeParse((await req.json()).email);
    if (!parsed.success) return failure('Enter a valid email.');
    const email = parsed.data;
    const blocked = await limitAuth(req,'recovery',email);
    if (blocked) return blocked;
    return await requestRecovery(email);
  } catch { return failure('Reset unavailable.',503); }
}
