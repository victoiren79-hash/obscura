import { ConfigurationError, safeErrorMessage } from './errors.ts';
import { getEnv, getEnvNumber } from './env.ts';

export interface LlmRequest {
  system: string;
  user: string;
  maxTokens?: number;
  /** Optional caller-owned deadline signal (used by the pipeline time budget). */
  signal?: AbortSignal;
}

export interface LlmClient {
  complete(request: LlmRequest): Promise<string>;
}

export class LlmError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(message: string, code = 'llm_error', retryable = false) {
    super(message);
    this.name = 'LlmError';
    this.code = code;
    this.retryable = retryable;
  }
}

export class LlmFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LlmFormatError';
  }
}

interface OpenAiChatResponse {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }>;
    };
  }>;
  error?: { message?: string };
}

function extractMessageContent(payload: OpenAiChatResponse): string | null {
  const content = payload.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    const joined = content
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('');
    return joined || null;
  }
  return null;
}

const DEFAULT_HTTP_RETRY_DELAYS_MS = [500, 1500, 3500] as const;
const MAX_HTTP_ATTEMPTS = 4;
const MAX_RETRY_AFTER_MS = 15_000;

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new LlmError('Overall analysis time budget exhausted.', 'llm_budget_exceeded', false));
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = () => {
      if (timer) clearTimeout(timer);
      reject(new LlmError('Overall analysis time budget exhausted.', 'llm_budget_exceeded', false));
    };
    timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function retryDelayMs(response: Response, attempt: number, retryDelaysMs: readonly number[]): number {
  const header = response.headers.get('retry-after');
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
    }
    const date = Date.parse(header);
    if (Number.isFinite(date)) {
      const delta = date - Date.now();
      if (delta > 0) return Math.min(delta, MAX_RETRY_AFTER_MS);
    }
  }
  return retryDelaysMs[Math.min(attempt - 1, retryDelaysMs.length - 1)] ?? 0;
}

export interface LlmClientOptions {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  retryDelaysMs?: readonly number[];
}

/**
 * One consistent OpenAI-compatible Chat Completions client used by all three
 * specialists, the Auditor, and correlation analysis. The API key is read from
 * server-side secrets only and never logged or returned.
 */
export function createLlmClient(options: LlmClientOptions = {}): LlmClient {
  const apiKey = (options.apiKey ?? getEnv('LLM_API_KEY') ?? '').trim();
  if (!apiKey) {
    throw new ConfigurationError(
      'LLM_API_KEY is not configured. Set it as a Supabase Edge Function secret.',
    );
  }

  const baseUrl = (options.baseUrl ?? getEnv('LLM_BASE_URL') ?? 'https://api.openai.com/v1')
    .trim()
    .replace(/\/+$/, '');
  const model = (options.model ?? getEnv('LLM_MODEL') ?? 'gpt-4o-mini').trim();
  const timeoutMs = options.timeoutMs ?? getEnvNumber('LLM_TIMEOUT_MS', 45_000);
  const fetchImpl = options.fetchImpl ?? fetch;
  const retryDelaysMs = options.retryDelaysMs ?? DEFAULT_HTTP_RETRY_DELAYS_MS;

  return {
    async complete(request: LlmRequest): Promise<string> {
      const endpoint = `${baseUrl}/chat/completions`;
      const body = JSON.stringify({
        model,
        messages: [
          { role: 'system', content: request.system },
          { role: 'user', content: request.user },
        ],
        temperature: 0,
        max_tokens: request.maxTokens ?? 1800,
        stream: false,
      });

      const externalSignal = request.signal;
      let lastError: LlmError | null = null;

      for (let attempt = 1; attempt <= MAX_HTTP_ATTEMPTS; attempt += 1) {
        if (externalSignal?.aborted) {
          throw new LlmError('Overall analysis time budget exhausted.', 'llm_budget_exceeded', false);
        }

        const controller = new AbortController();
        const onExternalAbort = () => controller.abort();
        externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const response = await fetchImpl(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
            body,
            signal: controller.signal,
          });

          const rawText = await response.text();

          if (!response.ok) {
            let providerMessage = '';
            try {
              const parsed = JSON.parse(rawText) as OpenAiChatResponse;
              providerMessage = parsed?.error?.message ?? '';
            } catch {
              // Non-JSON error body; ignore.
            }

            const retryable = response.status === 429 || response.status >= 500;
            if (response.status === 401 || response.status === 403) {
              lastError = new LlmError(
                'The configured LLM provider rejected the server credentials.',
                'llm_auth_error',
                false,
              );
            } else if (response.status === 429) {
              lastError = new LlmError(
                'LLM provider rate limit reached.',
                'llm_rate_limited',
                true,
              );
            } else {
              const detail = providerMessage
                ? `: ${providerMessage.replace(/\s+/g, ' ').trim().slice(0, 180)}`
                : '';
              lastError = new LlmError(
                `LLM provider returned HTTP ${response.status}${detail}`,
                'llm_http_error',
                retryable,
              );
            }

            if (!retryable || attempt >= MAX_HTTP_ATTEMPTS) throw lastError;
            await delay(retryDelayMs(response, attempt, retryDelaysMs), externalSignal);
            continue;
          }

          let payload: OpenAiChatResponse;
          try {
            payload = JSON.parse(rawText) as OpenAiChatResponse;
          } catch {
            throw new LlmError('LLM provider returned a non-JSON response envelope.', 'llm_bad_envelope');
          }

          const content = extractMessageContent(payload);
          if (!content || !content.trim()) {
            throw new LlmError('LLM provider returned an empty response.', 'llm_empty_response', true);
          }
          return content;
        } catch (error) {
          if (externalSignal?.aborted) {
            throw new LlmError('Overall analysis time budget exhausted.', 'llm_budget_exceeded', false);
          }
          if (error instanceof LlmError) {
            if (!error.retryable || attempt >= 2) throw error;
            lastError = error;
            await delay(retryDelaysMs[0] ?? 0, externalSignal);
            continue;
          }

          const isAbort = error instanceof Error && error.name === 'AbortError';
          lastError = new LlmError(
            isAbort
              ? `LLM request timed out after ${Math.round(timeoutMs / 1000)}s.`
              : `LLM request failed: ${safeErrorMessage(error, 160)}`,
            isAbort ? 'llm_timeout' : 'llm_network_error',
            true,
          );
          if (attempt >= 2) throw lastError;
          await delay(retryDelaysMs[0] ?? 0, externalSignal);
        } finally {
          clearTimeout(timer);
          externalSignal?.removeEventListener('abort', onExternalAbort);
        }
      }

      throw lastError ?? new LlmError('LLM request failed.');
    },
  };
}

/**
 * Wrap an LLM client so all calls share one overall deadline. In-flight requests
 * are aborted and later stages fail fast instead of leaving the Edge Function
 * hanging past its budget.
 */
export function withDeadline(
  llm: LlmClient,
  deadlineAt: number,
  now: () => number = Date.now,
): LlmClient {
  return {
    async complete(request: LlmRequest): Promise<string> {
      const remaining = deadlineAt - now();
      if (remaining <= 250) {
        throw new LlmError(
          'Overall analysis time budget was exhausted before this stage.',
          'llm_budget_exceeded',
          false,
        );
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), remaining);
      try {
        return await llm.complete({ ...request, signal: controller.signal });
      } catch (error) {
        if (controller.signal.aborted) {
          throw new LlmError(
            'Overall analysis time budget was exhausted before this stage completed.',
            'llm_budget_exceeded',
            false,
          );
        }
        throw error;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/**
 * Accept a raw JSON array, optionally wrapped in one markdown code fence.
 * Anything else is rejected as malformed.
 */
export function extractJsonArray(text: string): unknown[] {
  let candidate = text.trim();
  if (!candidate) throw new LlmFormatError('LLM response was empty.');

  const fenced = candidate.match(/^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```$/i);
  if (fenced) candidate = fenced[1].trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    throw new LlmFormatError('LLM response was not valid JSON.');
  }
  if (!Array.isArray(parsed)) {
    throw new LlmFormatError('LLM response must be a JSON array.');
  }
  return parsed;
}

/**
 * Call the LLM, parse a JSON array, and validate it strictly. Malformed output
 * is retried once (fresh call), then rejected. No partial salvage is attempted.
 */
export async function callJsonArray<T>(
  llm: LlmClient,
  request: LlmRequest,
  validate: (items: unknown[]) => T[],
  maxAttempts = 2,
): Promise<T[]> {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const text = await llm.complete(request);
      const array = extractJsonArray(text);
      return validate(array);
    } catch (error) {
      lastError = error;
      // Retry only malformed/unsupported output (fresh sample). Transport errors
      // are already bounded by the client and must not multiply timeouts.
      if (!(error instanceof LlmFormatError) || attempt >= maxAttempts) break;
    }
  }
  if (lastError instanceof Error) throw lastError;
  throw new LlmFormatError('LLM response could not be validated.');
}
