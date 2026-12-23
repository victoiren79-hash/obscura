import { InputValidationError } from '../_shared/errors.ts';
import { normalizeInput } from '../_shared/evidence.ts';
import {
  emptyResponse,
  errorResponse,
  json,
  methodNotAllowed,
  readJsonBody,
} from '../_shared/http.ts';
import { createLlmClient } from '../_shared/llm.ts';
import { runAnalysisPipeline } from '../_shared/pipeline.ts';
import { createServiceClient, createSupabaseRepository } from '../_shared/supabase.ts';

/**
 * analyze-footprint — the single browser-facing entrypoint.
 * Flow: validate inputs → submission → evidence → 3 agents → code gate →
 * Auditor → correlation → deterministic scoring → persist → payload.
 */
Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return emptyResponse(req);
  if (req.method !== 'POST') return methodNotAllowed(req);

  try {
    const body = await readJsonBody(req, 32 * 1024);
    const normalized = normalizeInput(body);
    if (!normalized.ok) throw new InputValidationError(normalized.errors);

    const llm = createLlmClient();
    const repository = createSupabaseRepository(createServiceClient());
    const result = await runAnalysisPipeline(normalized.value, { llm, repository });

    return json(req, result, 200);
  } catch (error) {
    return errorResponse(
      req,
      error,
      'Analysis failed due to an unexpected server error. Please try again.',
    );
  }
});
