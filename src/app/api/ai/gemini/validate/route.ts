import { NextRequest, NextResponse } from 'next/server';
import { requireAuthUser } from '@/lib/server-auth';
import {
  missingGeminiKeyError,
  resolveRequestGeminiApiKey,
  validateGeminiApiKeyUpstream,
} from '@/lib/gemini-server';

export async function POST(request: NextRequest) {
  const auth = await requireAuthUser();
  if (!auth.success) {
    return NextResponse.json(
      {
        valid: false,
        code: 'UNAUTHORIZED',
        error: auth.error,
      },
      { status: auth.status }
    );
  }

  // Validation strictly checks the user-supplied header key (never server env fallback)
  const resolved = resolveRequestGeminiApiKey(request.headers, {
    allowServerFallback: false,
  });

  if (!resolved.apiKey) {
    const missing = missingGeminiKeyError();
    return NextResponse.json(
      {
        valid: false,
        code: missing.code,
        error: 'Please enter a valid Gemini API key before testing the connection.',
      },
      { status: missing.status }
    );
  }

  const result = await validateGeminiApiKeyUpstream(resolved.apiKey);
  if (result.valid) {
    return NextResponse.json({ valid: true });
  }

  return NextResponse.json(
    {
      valid: false,
      code: result.code,
      error: result.error,
    },
    { status: result.status }
  );
}
