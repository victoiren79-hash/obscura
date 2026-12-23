import { getEnv } from './env.ts';
import { AppError, safeErrorMessage } from './errors.ts';
import { LlmError, LlmFormatError } from './llm.ts';

export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin');
  const configured = (getEnv('ALLOWED_ORIGINS') ?? '*')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  const allowAll = configured.length === 0 || configured.includes('*');

  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type, x-obscura-internal-secret',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (allowAll) {
    headers['Access-Control-Allow-Origin'] = '*';
  } else if (origin && configured.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...corsHeaders(req),
    },
  });
}

export function emptyResponse(req: Request, status = 204): Response {
  return new Response(null, { status, headers: corsHeaders(req) });
}

export function methodNotAllowed(req: Request): Response {
  const response = json(req, { error: 'Method not allowed. Use POST.', code: 'method_not_allowed' }, 405);
  response.headers.set('Allow', 'POST, OPTIONS');
  return response;
}

export function errorResponse(req: Request, error: unknown, fallbackMessage = 'Request failed.'): Response {
  if (error instanceof AppError) {
    return json(
      req,
      {
        error: error.message,
        code: error.code,
        ...(error.details.length > 0 ? { details: error.details } : {}),
      },
      error.status,
    );
  }
  if (error instanceof LlmError || error instanceof LlmFormatError) {
    return json(
      req,
      {
        error: `The analysis model could not complete this request: ${safeErrorMessage(error, 220)}`,
        code: 'llm_error',
      },
      502,
    );
  }
  if (error instanceof RangeError) {
    return json(req, { error: safeErrorMessage(error, 220), code: 'invalid_input' }, 400);
  }
  console.error('[obscura] Unhandled server error:', safeErrorMessage(error, 600));
  return json(req, { error: fallbackMessage, code: 'internal_error' }, 500);
}

export async function readJsonBody(req: Request, maxBytes = 32 * 1024): Promise<unknown> {
  const contentType = (req.headers.get('content-type') ?? '').toLowerCase();
  if (contentType && !contentType.includes('application/json')) {
    throw new AppError('Content-Type must be application/json.', {
      status: 415,
      code: 'unsupported_media_type',
    });
  }
  const contentLength = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new AppError('Request body is too large.', { status: 413, code: 'payload_too_large' });
  }
  const text = await req.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    throw new AppError('Request body is too large.', { status: 413, code: 'payload_too_large' });
  }
  if (!text.trim()) {
    throw new AppError('Request body must be valid JSON.', { status: 400, code: 'invalid_json' });
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new AppError('Request body must be valid JSON.', { status: 400, code: 'invalid_json' });
  }
}

function timingSafeEqualStrings(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  // Compare over the longer length so timing does not reveal secret length.
  const length = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let index = 0; index < length; index += 1) {
    diff |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return diff === 0;
}

/**
 * Helper Edge Functions (specialist-agents, auditor, correlation, scoring) are
 * not browser-facing. They require a server-only shared secret header. If the
 * secret is not configured, access is denied (fail closed).
 */
export function isInternalRequestAuthorized(req: Request): boolean {
  const configured = getEnv('OBSCURA_INTERNAL_SECRET');
  const provided = req.headers.get('x-obscura-internal-secret');
  if (!configured || !provided) return false;
  return timingSafeEqualStrings(configured, provided);
}

export function requireInternalRequest(req: Request): Response | null {
  if (isInternalRequestAuthorized(req)) return null;
  return json(req, { error: 'Unauthorized.', code: 'unauthorized' }, 401);
}
