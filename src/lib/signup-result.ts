export type SignupResult =
  | { ok: true; requiresConfirmation: true }
  | { ok: false; error: string };

// Older API versions may report success after auto-confirming an email.
export async function readSignupResult(response: Response): Promise<SignupResult> {
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.success !== true) {
    return {
      ok: false,
      error: typeof body?.error === 'string' ? body.error : 'Could not confirm registration.',
    };
  }
  if (body.requiresConfirmation !== true || body.session) {
    return { ok: false, error: 'Email verification is unavailable. Please contact support.' };
  }
  return { ok: true, requiresConfirmation: true };
}
