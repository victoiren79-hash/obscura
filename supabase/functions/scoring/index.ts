import { InputValidationError } from '../_shared/errors.ts';
import {
  emptyResponse,
  errorResponse,
  json,
  methodNotAllowed,
  readJsonBody,
  requireInternalRequest,
} from '../_shared/http.ts';
import { computeScores } from '../_shared/scoring.ts';
import type { CorrelationPair } from '../_shared/types.ts';
import { parseAcceptedFindings } from '../_shared/validation.ts';

function parsePairs(raw: unknown): CorrelationPair[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new InputValidationError(['"correlation_pairs" must be an array.']);
  return raw.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new InputValidationError([`correlation_pairs[${index}] must be an object.`]);
    }
    const record = entry as Record<string, unknown>;
    if (typeof record.finding_id_a !== 'string' || typeof record.finding_id_b !== 'string') {
      throw new InputValidationError([
        `correlation_pairs[${index}] must include string finding_id_a and finding_id_b.`,
      ]);
    }
    return {
      finding_id_a: record.finding_id_a,
      finding_id_b: record.finding_id_b,
      combined_risk_description:
        typeof record.combined_risk_description === 'string' ? record.combined_risk_description : '',
    };
  });
}

/**
 * scoring — internal helper endpoint exposing computeScores(...).
 * Pure deterministic code: no LLM call, no network call.
 * Input: { accepted_findings: [...], correlation_pairs: [...] }.
 * Protected by OBSCURA_INTERNAL_SECRET.
 */
Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return emptyResponse(req);
  if (req.method !== 'POST') return methodNotAllowed(req);
  const unauthorized = requireInternalRequest(req);
  if (unauthorized) return unauthorized;

  try {
    const body = await readJsonBody(req, 1024 * 1024);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new InputValidationError(['Request body must be a JSON object.']);
    }
    const record = body as Record<string, unknown>;
    const accepted = parseAcceptedFindings(record.accepted_findings ?? record.findings);
    const pairs = parsePairs(record.correlation_pairs ?? record.correlations);
    const result = computeScores(accepted, pairs);
    return json(req, result);
  } catch (error) {
    return errorResponse(req, error, 'Scoring failed.');
  }
});
