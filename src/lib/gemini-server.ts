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

export const GEMINI_CHAT_MAX_OUTPUT_TOKENS = 8192;
export const GEMINI_CHAT_THINKING_BUDGET = 512;
export const GEMINI_CHAT_TIMEOUT_MS = 45_000;

export interface ExtractedGeminiCandidate {
  text: string;
  finishReason: string | null;
}

/**
 * Extracts all visible text parts from `candidates[0].content.parts`,
 * strictly excluding internal reasoning parts (`part.thought === true`),
 * and preserves `finishReason` for truncation handling.
 */
export function extractGeminiCandidateText(json: any): ExtractedGeminiCandidate {
  const candidate = json?.candidates?.[0];
  const finishReason =
    typeof candidate?.finishReason === 'string' ? candidate.finishReason : null;
  const parts = candidate?.content?.parts;

  if (!Array.isArray(parts)) {
    return { text: '', finishReason };
  }

  const text = parts
    .filter(
      (part: any) =>
        part &&
        part.thought !== true &&
        typeof part.text === 'string' &&
        part.text.length > 0
    )
    .map((part: any) => part.text)
    .join('')
    .trim();

  return { text, finishReason };
}

function isUnsupportedThinkingConfigError(
  httpStatus: number,
  rawBodyText: string
): boolean {
  if (httpStatus !== 400) return false;
  const lower = rawBodyText.toLowerCase();
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('api_key_not_found')
  ) {
    return false;
  }
  return (
    lower.includes('thinkingconfig') ||
    lower.includes('thinking_config') ||
    lower.includes('thinkingbudget') ||
    lower.includes('thinking_budget') ||
    (lower.includes('unknown name') && lower.includes('thinking'))
  );
}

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
        const { text: candidateText } = extractGeminiCandidateText(json);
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
  finishReason?: string | null;
  wasTruncated?: boolean;
  mappedError?: MappedGeminiError;
}

export function buildGeminiChatRequestBody(params: {
  systemPrompt: string;
  turns: ReadonlyArray<GeminiChatMessageTurn>;
  includeThinkingConfig?: boolean;
  maxOutputTokens?: number;
  thinkingBudget?: number;
}) {
  const {
    systemPrompt,
    turns,
    includeThinkingConfig = true,
    maxOutputTokens = GEMINI_CHAT_MAX_OUTPUT_TOKENS,
    thinkingBudget = GEMINI_CHAT_THINKING_BUDGET,
  } = params;

  const contents = turns.map((turn) => ({
    role: turn.role,
    parts: [{ text: turn.text }],
  }));

  const generationConfig: Record<string, unknown> = {
    temperature: 0.4,
    maxOutputTokens,
  };

  if (includeThinkingConfig) {
    generationConfig.thinkingConfig = {
      thinkingBudget,
    };
  }

  return {
    systemInstruction: {
      parts: [{ text: systemPrompt }],
    },
    contents,
    generationConfig,
  };
}

function joinContinuedReplyText(initialText: string, continuationText: string): string {
  const first = initialText.trimEnd();
  const second = continuationText.trimStart();
  if (!second) return first;
  if (!first) return second;

  // If the continuation begins with a markdown block (heading, list, newline) or
  // the initial text ends with sentence punctuation, separate cleanly.
  if (
    /^(#{1,4}\s|[-*•]\s|\d+[.)]\s)/.test(second) ||
    /[.!?:\n]$/.test(first)
  ) {
    return `${first}\n${second}`;
  }
  // If continuation starts with punctuation (comma, period, closing paren), join directly.
  if (/^[,.;:!?)\]]/.test(second)) {
    return `${first}${second}`;
  }
  return `${first} ${second}`;
}

/**
 * Invokes Gemini `generateContent` for multi-turn personal finance advisor chat
 * using ONLY the `x-goog-api-key` header (never URL query strings):
 * - Configures a generous `maxOutputTokens` (`8192`) and controlled `thinkingBudget` (`512`)
 *   so internal reasoning never starves the visible reply.
 * - Retries cleanly without `thinkingConfig` if a fallback model rejects it with HTTP `400`.
 * - Falls back across the 2026 Flash model chain on HTTP `404`.
 * - Joins all non-thought candidate text parts (`part.thought !== true`) and automatically
 *   continues once if `finishReason === 'MAX_TOKENS'`, surfacing `wasTruncated` otherwise.
 */
export async function callGeminiChatWithFallback(params: {
  apiKey: string;
  systemPrompt: string;
  turns: ReadonlyArray<GeminiChatMessageTurn>;
  models?: readonly string[];
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxOutputTokens?: number;
  thinkingBudget?: number;
}): Promise<GeminiChatCallResult> {
  const {
    apiKey,
    systemPrompt,
    turns,
    models = GEMINI_CHAT_MODEL_CHAIN,
    fetchImpl = fetch,
    timeoutMs = GEMINI_CHAT_TIMEOUT_MS,
    maxOutputTokens = GEMINI_CHAT_MAX_OUTPUT_TOKENS,
    thinkingBudget = GEMINI_CHAT_THINKING_BUDGET,
  } = params;

  async function invokeModelOnce(
    model: string,
    activeTurns: ReadonlyArray<GeminiChatMessageTurn>,
    includeThinkingConfig: boolean
  ): Promise<
    | { networkError: true }
    | { networkError: false; ok: true; extracted: ExtractedGeminiCandidate }
    | { networkError: false; ok: false; status: number; errorText: string }
  > {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const payload = buildGeminiChatRequestBody({
        systemPrompt,
        turns: activeTurns,
        includeThinkingConfig,
        maxOutputTokens,
        thinkingBudget,
      });

      const res = await fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        }
      );

      if (res.ok) {
        const json = await res.json();
        return {
          networkError: false,
          ok: true,
          extracted: extractGeminiCandidateText(json),
        };
      }

      const errorText = await res.text().catch(() => '');
      return {
        networkError: false,
        ok: false,
        status: res.status,
        errorText,
      };
    } catch {
      return { networkError: true };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  let lastStatus = 502;
  let lastErrorText = '';

  for (const model of models) {
    let usedThinkingConfig = true;
    let attempt = await invokeModelOnce(model, turns, true);

    // If this model rejects thinkingConfig with HTTP 400, retry cleanly without thinkingConfig
    if (
      !attempt.networkError &&
      !attempt.ok &&
      isUnsupportedThinkingConfigError(attempt.status, attempt.errorText)
    ) {
      usedThinkingConfig = false;
      attempt = await invokeModelOnce(model, turns, false);
    }

    if (attempt.networkError) {
      return {
        ok: false,
        mappedError: {
          status: 502,
          code: 'UPSTREAM_ERROR',
          error:
            'Network timeout or error while contacting Gemini AI. Please check your connection and try again.',
        },
      };
    }

    if (!attempt.ok) {
      lastStatus = attempt.status;
      lastErrorText = attempt.errorText;

      if (attempt.status === 404) {
        continue;
      }

      return {
        ok: false,
        mappedError: classifyGeminiUpstreamError(attempt.status, attempt.errorText),
      };
    }

    const { text: initialReplyText, finishReason } = attempt.extracted;

    if (!initialReplyText) {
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

    // If Gemini hit MAX_TOKENS, seamlessly attempt a single bounded continuation
    if (finishReason === 'MAX_TOKENS') {
      const continuationTurns: GeminiChatMessageTurn[] = [
        ...turns,
        { role: 'model', text: initialReplyText },
        {
          role: 'user',
          text: 'Continue seamlessly from the exact point where your previous response stopped. Do not repeat earlier text.',
        },
      ];

      const contAttempt = await invokeModelOnce(
        model,
        continuationTurns,
        usedThinkingConfig
      );

      if (!contAttempt.networkError && contAttempt.ok && contAttempt.extracted.text) {
        const combinedText = joinContinuedReplyText(
          initialReplyText,
          contAttempt.extracted.text
        );
        const finalReason = contAttempt.extracted.finishReason;
        return {
          ok: true,
          modelUsed: model,
          replyText: combinedText,
          finishReason: finalReason,
          wasTruncated: finalReason === 'MAX_TOKENS',
        };
      }

      // Preserve the partial response and surface truncation explicitly
      return {
        ok: true,
        modelUsed: model,
        replyText: initialReplyText,
        finishReason: 'MAX_TOKENS',
        wasTruncated: true,
      };
    }

    return {
      ok: true,
      modelUsed: model,
      replyText: initialReplyText,
      finishReason,
      wasTruncated: false,
    };
  }

  return {
    ok: false,
    mappedError: classifyGeminiUpstreamError(lastStatus, lastErrorText),
  };
}
