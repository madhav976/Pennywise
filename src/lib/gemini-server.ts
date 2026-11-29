import 'server-only';

export const BYOK_GEMINI_HEADER = 'X-Gemini-Api-Key';

export const GEMINI_VISION_MODEL_CHAIN = [
  'gemini-2.5-flash',
  'gemini-3.5-flash',
  'gemini-3.1-flash-lite-preview',
  'gemini-3.1-flash-lite',
] as const;

export const GEMINI_CHAT_MODEL_CHAIN = [
  'gemini-2.5-flash',
  'gemini-3.5-flash',
  'gemini-3.1-flash-lite-preview',
  'gemini-3.1-flash-lite',
] as const;

export type GeminiErrorCode =
  | 'UNAUTHORIZED'
  | 'MISSING_KEY'
  | 'INVALID_KEY'
  | 'QUOTA_EXCEEDED'
  | 'UPSTREAM_ERROR';

export interface MappedGeminiError {
  status: number;
  code: GeminiErrorCode;
  error: string;
}

export interface ResolvedGeminiKey {
  apiKey: string | null;
  source: 'user_header' | 'server_env' | 'none';
  rejectedEmptyUserHeader: boolean;
}

export function sanitizeServerApiKey(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (
    trimmed === 'your-gemini-api-key' ||
    trimmed === 'YOUR_GEMINI_API_KEY'
  ) {
    return null;
  }
  return trimmed;
}

/**
 * Resolves the Gemini API key for an incoming server request:
 * 1. User-supplied BYOK header (`x-gemini-api-key` or `x-goog-api-key`) takes priority.
 *    If the header is explicitly sent as whitespace/placeholder, rejects it rather than
 *    silently masking a misconfigured user key with a server key.
 * 2. Falls back to `process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY`
 *    only when no BYOK header was sent and `allowServerFallback` is true.
 */
export function resolveRequestGeminiApiKey(
  headers: Pick<Headers, 'get'>,
  options: { allowServerFallback?: boolean } = { allowServerFallback: true }
): ResolvedGeminiKey {
  const rawByok =
    headers.get('x-gemini-api-key') ?? headers.get('x-goog-api-key');

  if (rawByok !== null) {
    const cleanUserKey = sanitizeServerApiKey(rawByok);
    if (!cleanUserKey) {
      return {
        apiKey: null,
        source: 'none',
        rejectedEmptyUserHeader: true,
      };
    }
    return {
      apiKey: cleanUserKey,
      source: 'user_header',
      rejectedEmptyUserHeader: false,
    };
  }

  if (options.allowServerFallback !== false) {
    const envKey = sanitizeServerApiKey(
      process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY
    );
    if (envKey) {
      return {
        apiKey: envKey,
        source: 'server_env',
        rejectedEmptyUserHeader: false,
      };
    }
  }

  return {
    apiKey: null,
    source: 'none',
    rejectedEmptyUserHeader: false,
  };
}

/**
 * Maps upstream Google Generative Language HTTP statuses & error payloads into
 * safe, secret-free HTTP responses for Pennywise clients.
 */
export function classifyGeminiUpstreamError(
  httpStatus: number,
  rawBodyText: string = ''
): MappedGeminiError {
  const upperBody = rawBodyText.toUpperCase();

  if (
    httpStatus === 401 ||
    httpStatus === 403 ||
    (httpStatus === 400 &&
      (upperBody.includes('API_KEY_INVALID') ||
        upperBody.includes('API KEY NOT VALID') ||
        upperBody.includes('API_KEY_NOT_FOUND') ||
        upperBody.includes('UNAUTHENTICATED') ||
        upperBody.includes('PERMISSION_DENIED') ||
        upperBody.includes('INVALID API KEY')))
  ) {
    return {
      status: 401,
      code: 'INVALID_KEY',
      error:
        'Invalid or unauthorized Gemini API key. Check your key in Settings → AI & Integrations → Gemini OCR.',
    };
  }

  if (httpStatus === 429 || upperBody.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      code: 'QUOTA_EXCEEDED',
      error:
        'Gemini API quota or rate limit exceeded for this key. Please wait a moment or check your Google AI Studio quota.',
    };
  }

  if (httpStatus === 400) {
    return {
      status: 400,
      code: 'INVALID_KEY',
      error:
        'Gemini rejected the request or API key format. Verify your key in Settings → AI & Integrations → Gemini OCR.',
    };
  }

  return {
    status: 502,
    code: 'UPSTREAM_ERROR',
    error:
      'Gemini OCR service is temporarily unavailable. Please try again or enter the expense manually.',
  };
}

export function missingGeminiKeyError(): MappedGeminiError {
  return {
    status: 400,
    code: 'MISSING_KEY',
    error:
      'No Gemini API key configured. Add your personal Gemini API key in Settings → AI & Integrations → Gemini OCR.',
  };
}

/**
 * Validates a Gemini API key against Google's models endpoint using ONLY the
 * `x-goog-api-key` HTTP header (never passing secrets in URL query parameters).
 */
export async function validateGeminiApiKeyUpstream(
  apiKey: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ valid: true } | ({ valid: false } & MappedGeminiError)> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10_000);

  try {
    const res = await fetchImpl(
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1',
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'x-goog-api-key': apiKey,
        },
        signal: controller.signal,
      }
    );

    if (res.ok) {
      return { valid: true };
    }

    const bodyText = await res.text().catch(() => '');
    const mapped = classifyGeminiUpstreamError(res.status, bodyText);
    return { valid: false, ...mapped };
  } catch {
    return {
      valid: false,
      status: 502,
      code: 'UPSTREAM_ERROR',
      error:
        'Could not reach Google Gemini API to verify this key. Check your internet connection and try again.',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export interface GeminiVisionCallResult {
  ok: boolean;
  modelUsed?: string;
  candidateText?: string;
  mappedError?: MappedGeminiError;
}

/**
 * Invokes Gemini multimodal `generateContent` using `x-goog-api-key` header only.
 * If a newly issued 2026 Google AI Studio key receives HTTP 404 (`NOT_FOUND`) on
 * `gemini-2.5-flash`, automatically retries with `gemini-3.5-flash` and
 * `gemini-3.1-flash-lite` before failing.
 */
export async function callGeminiVisionWithFallback(params: {
  apiKey: string;
  prompt: string;
  mimeType: string;
  imageBase64: string;
  models?: readonly string[];
  fetchImpl?: typeof fetch;
}): Promise<GeminiVisionCallResult> {
  const {
    apiKey,
    prompt,
    mimeType,
    imageBase64,
    models = GEMINI_VISION_MODEL_CHAIN,
    fetchImpl = fetch,
  } = params;

  let lastStatus = 502;
  let lastErrorText = '';

  for (const model of models) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 28_000);

    try {
      const res = await fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: prompt },
                  {
                    inlineData: {
                      mimeType,
                      data: imageBase64,
                    },
                  },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.0,
            },
          }),
          signal: controller.signal,
        }
      );

      if (res.ok) {
        const json = await res.json();
        const candidateText =
          json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        if (!candidateText) {
          return {
            ok: false,
            mappedError: {
              status: 502,
              code: 'UPSTREAM_ERROR',
              error:
                'Gemini returned an empty OCR response. Please retake a clearer photo or enter the receipt manually.',
            },
          };
        }
        return {
          ok: true,
          modelUsed: model,
          candidateText,
        };
      }

      lastStatus = res.status;
      lastErrorText = await res.text().catch(() => '');

      // Retry next model in chain ONLY when Google returns 404 (model unavailable for newly created key)
      if (res.status === 404) {
        continue;
      }

      return {
        ok: false,
        mappedError: classifyGeminiUpstreamError(res.status, lastErrorText),
      };
    } catch {
      return {
        ok: false,
        mappedError: {
          status: 502,
          code: 'UPSTREAM_ERROR',
          error:
            'Network timeout or error while contacting Gemini OCR. Please try again.',
        },
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  return {
    ok: false,
    mappedError: classifyGeminiUpstreamError(lastStatus, lastErrorText),
  };
}

export interface GeminiChatMessageTurn {
  role: 'user' | 'model';
  text: string;
}

export interface GeminiChatCallResult {
  ok: boolean;
  modelUsed?: string;
  replyText?: string;
  mappedError?: MappedGeminiError;
}

/**
 * Invokes Gemini `generateContent` for multi-turn personal finance advisor chat
 * using ONLY the `x-goog-api-key` header (never URL query strings) and the 2026
 * Flash model fallback chain on HTTP 404.
 */
export async function callGeminiChatWithFallback(params: {
  apiKey: string;
  systemPrompt: string;
  turns: ReadonlyArray<GeminiChatMessageTurn>;
  models?: readonly string[];
  fetchImpl?: typeof fetch;
}): Promise<GeminiChatCallResult> {
  const {
    apiKey,
    systemPrompt,
    turns,
    models = GEMINI_CHAT_MODEL_CHAIN,
    fetchImpl = fetch,
  } = params;

  const contents = turns.map((turn) => ({
    role: turn.role,
    parts: [{ text: turn.text }],
  }));

  let lastStatus = 502;
  let lastErrorText = '';

  for (const model of models) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30_000);

    try {
      const res = await fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: systemPrompt }],
            },
            contents,
            generationConfig: {
              temperature: 0.4,
              maxOutputTokens: 1024,
            },
          }),
          signal: controller.signal,
        }
      );

      if (res.ok) {
        const json = await res.json();
        const parts = json?.candidates?.[0]?.content?.parts;
        const replyText = Array.isArray(parts)
          ? parts
              .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
              .join('')
              .trim()
          : '';

        if (!replyText) {
          return {
            ok: false,
            mappedError: {
              status: 502,
              code: 'UPSTREAM_ERROR',
              error:
                'Gemini returned an empty response. Please try asking again.',
            },
          };
        }

        return {
          ok: true,
          modelUsed: model,
          replyText,
        };
      }

      lastStatus = res.status;
      lastErrorText = await res.text().catch(() => '');

      if (res.status === 404) {
        continue;
      }

      return {
        ok: false,
        mappedError: classifyGeminiUpstreamError(res.status, lastErrorText),
      };
    } catch {
      return {
        ok: false,
        mappedError: {
          status: 502,
          code: 'UPSTREAM_ERROR',
          error:
            'Network timeout or error while contacting Gemini AI. Please check your connection and try again.',
        },
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  return {
    ok: false,
    mappedError: classifyGeminiUpstreamError(lastStatus, lastErrorText),
  };
}
