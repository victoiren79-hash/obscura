import { auditFindings } from '../_shared/auditor.ts';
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
import { parseEvidenceItems, parseTaggedRawFindings } from '../_shared/validation.ts';

/**
 * auditor — internal helper endpoint exposing auditFindings(rawFindings).
 * Input: { findings: tagged raw findings, evidence: evidence catalog }.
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
    const findings = parseTaggedRawFindings(record.findings);
    const evidence = parseEvidenceItems(record.evidence);
    const llm = createLlmClient();
    const result = await auditFindings(findings, evidence, llm);
    return json(req, result);
  } catch (error) {
    return errorResponse(req, error, 'Audit failed.');
  }
});
