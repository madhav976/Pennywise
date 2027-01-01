import { z } from 'zod';
import { failure, limitAuth } from '@/lib/auth-guard';
import { requestConfirmation } from '@/lib/auth-requests';

const schema = z.object({ email: z.string().trim().max(254).email().toLowerCase() });

export async function POST(request: Request) {
  try {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return failure('Enter a valid email address.');
    const { email } = parsed.data;
    // A resend and a signup both send confirmation mail. Share their abuse limits.
    const blocked = await limitAuth(request, 'signup', email);
    if (blocked) return blocked;
    return await requestConfirmation(email);
  } catch {
    return failure('Unable to request a new link. Try again later.', 503);
  }
}
