import { InputValidationError, safeErrorMessage } from '../_shared/errors.ts';
import { collectEvidence, normalizeInput } from '../_shared/evidence.ts';
import {
  emptyResponse,
  errorResponse,
  json,
  methodNotAllowed,
  readJsonBody,
  requireInternalRequest,
} from '../_shared/http.ts';
import { createLlmClient } from '../_shared/llm.ts';
import {
  SPECIALIST_DEFINITIONS,
  analyzeIdentityOsint,
  analyzeSocialEngineering,
  analyzeTechnicalInfra,
  runSpecialists,
} from '../_shared/specialists.ts';
import type { AgentCategory, SpecialistStatus } from '../_shared/types.ts';
import { AGENT_CATEGORIES } from '../_shared/types.ts';

/**
 * specialist-agents — internal helper endpoint.
 * Exports the three specialist agents (analyzeIdentityOsint,
 * analyzeSocialEngineering, analyzeTechnicalInfra) through one server-to-server
 * interface. Protected by OBSCURA_INTERNAL_SECRET. Does not persist anything.
 */
Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return emptyResponse(req);
  if (req.method !== 'POST') return methodNotAllowed(req);
  const unauthorized = requireInternalRequest(req);
  if (unauthorized) return unauthorized;

  try {
    const raw = await readJsonBody(req, 32 * 1024);
    const body = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
    if (!body) throw new InputValidationError(['Request body must be a JSON object.']);

    const agentValue = body.agent ?? 'all';
    if (agentValue !== 'all' && !(AGENT_CATEGORIES as readonly string[]).includes(String(agentValue))) {
      throw new InputValidationError([
        `"agent" must be "all" or one of: ${AGENT_CATEGORIES.join(', ')}.`,
      ]);
    }

    const normalized = normalizeInput(body);
    if (!normalized.ok) throw new InputValidationError(normalized.errors);

    const llm = createLlmClient();
    const evidenceResult = await collectEvidence(normalized.value, crypto.randomUUID());
    const context = {
      input: normalized.value,
      evidence: evidenceResult.evidence,
      limitations: evidenceResult.limitations,
    };

    if (agentValue !== 'all') {
      const category = agentValue as AgentCategory;
      const definition = SPECIALIST_DEFINITIONS.find((entry) => entry.category === category);
      if (!definition) throw new InputValidationError([`Unknown agent "${String(agentValue)}".`]);
      try {
        const findings = await definition.analyze(context, llm);
        const tagged = findings.map((finding) => ({
          ...finding,
          id: crypto.randomUUID(),
          agent_category: category,
        }));
        const status: Partial<Record<AgentCategory, SpecialistStatus>> = {
          [category]: { status: 'succeeded', finding_count: tagged.length, error: null },
        };
        return json(req, {
          findings: tagged,
          raw_count: tagged.length,
          specialist_status: status,
          limitations: evidenceResult.limitations,
          evidence: evidenceResult.evidence,
          retrieval: evidenceResult.retrieval,
          persisted: false,
        });
      } catch (error) {
        const message = safeErrorMessage(error, 220);
        const status: Partial<Record<AgentCategory, SpecialistStatus>> = {
          [category]: { status: 'failed', finding_count: 0, error: message },
        };
        return json(req, {
          findings: [],
          raw_count: 0,
          specialist_status: status,
          limitations: [
            ...evidenceResult.limitations,
            `${definition.functionName} failed: ${message}`,
          ],
          evidence: evidenceResult.evidence,
          retrieval: evidenceResult.retrieval,
          persisted: false,
        });
      }
    }

    const result = await runSpecialists(context, llm);
    return json(req, {
      findings: result.findings,
      raw_count: result.raw_count,
      specialist_status: result.status,
      limitations: [...evidenceResult.limitations, ...result.limitations],
      evidence: evidenceResult.evidence,
      retrieval: evidenceResult.retrieval,
      persisted: false,
    });
  } catch (error) {
    return errorResponse(req, error, 'Specialist analysis failed.');
  }
});

// Explicit references keep the three required specialist exports discoverable
// from this Edge Function module.
export { analyzeIdentityOsint, analyzeSocialEngineering, analyzeTechnicalInfra };
