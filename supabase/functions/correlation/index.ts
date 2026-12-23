import { findCorrelations } from '../_shared/correlation.ts';
import { InputValidationError } from '../_shared/errors.ts';
import {
  emptyResponse,
  errorResponse,
  json,
  methodNotAllowed,
  readJsonBody,
  requireInternalRequest,
} from '../_shared/http.ts';
import { createLlmClient } from '../_shared/llm.ts';
import { parseAcceptedFindings, parseEvidenceItems } from '../_shared/validation.ts';

/**
 * correlation — internal helper endpoint exposing findCorrelations(...).
 * Input: { accepted_findings: [...], evidence?: [...] }.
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
    const evidence = record.evidence === undefined ? [] : parseEvidenceItems(record.evidence);
    const llm = createLlmClient();
    const correlations = await findCorrelations(accepted, llm, evidence);
    return json(req, { correlations, count: correlations.length });
  } catch (error) {
    return errorResponse(req, error, 'Correlation analysis failed.');
  }
});
