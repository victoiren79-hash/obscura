import { acceptedOnly, auditFindings } from './auditor.ts';
import { findCorrelations } from './correlation.ts';
import { getEnvNumber } from './env.ts';
import { AppError, InputValidationError, UpstreamError, safeErrorMessage } from './errors.ts';
import { collectEvidence, normalizeInput } from './evidence.ts';
import type { EvidenceCollectionOptions } from './evidence.ts';
import { withDeadline } from './llm.ts';
import type { LlmClient } from './llm.ts';
import { computeScores } from './scoring.ts';
import { runSpecialists } from './specialists.ts';
import type {
  AnalysisMeta,
  AnalysisPayload,
  AnalysisPayload as Payload,
  AuditStatus,
  CorrelationRecord,
  CorrelationStatus,
  EvidenceCollectionResult,
  EvidenceItem,
  FindingRecord,
  NormalizedInput,
  ScoredFinding,
  SpecialistStatus,
} from './types.ts';
import { AGENT_CATEGORIES } from './types.ts';

export interface CreateSubmissionData {
  id: string;
  linkedin_url: string;
  github_username: string;
  portfolio_url: string | null;
  bio: string | null;
  access_token_hash: string;
}

export interface PersistAssessmentData {
  submission_id: string;
  evidence: EvidenceItem[];
  analysis_meta: AnalysisMeta;
  findings: FindingRecord[];
  correlations: CorrelationRecord[];
  score: {
    total_score: number;
    raw_count: number;
    accepted_count: number;
  };
}

export interface AssessmentRepository {
  createSubmission(data: CreateSubmissionData): Promise<void>;
  persistAssessment(data: PersistAssessmentData): Promise<void>;
  markSubmissionFailed?(
    submissionId: string,
    patch: { evidence_items: EvidenceItem[]; analysis_meta: Record<string, unknown> },
  ): Promise<void>;
}

export type EvidenceCollector = (
  input: NormalizedInput,
  submissionId: string,
  options?: EvidenceCollectionOptions,
) => Promise<EvidenceCollectionResult>;

export interface PipelineDeps {
  llm: LlmClient;
  repository: AssessmentRepository;
  collectEvidence?: EvidenceCollector;
  evidenceOptions?: EvidenceCollectionOptions;
  newId?: () => string;
  nowMs?: () => number;
  timeBudgetMs?: number;
  accessTokenFactory?: () => string;
}

export const DEFAULT_PIPELINE_TIME_BUDGET_MS = 100_000;

export async function generateAccessToken(): Promise<string> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export async function hashAccessToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Single backend pipeline:
 *   submission → evidence → 3 parallel specialists → deterministic gate →
 *   Auditor → correlation → deterministic scoring → persistence → payload.
 *
 * The LLM client is dependency-injected so the same pipeline can run in Supabase
 * Edge Functions (OpenAI-compatible provider) and under deterministic tests.
 */
export async function runAnalysisPipeline(
  rawInput: NormalizedInput | unknown,
  deps: PipelineDeps,
): Promise<AnalysisPayload> {
  const normalized = normalizeInput(rawInput);
  if (!normalized.ok) throw new InputValidationError(normalized.errors);
  const input = normalized.value;

  const newId = deps.newId ?? (() => crypto.randomUUID());
  const nowMs = deps.nowMs ?? (() => Date.now());
  const timeBudgetMs = deps.timeBudgetMs ?? getEnvNumber('PIPELINE_TIME_BUDGET_MS', DEFAULT_PIPELINE_TIME_BUDGET_MS);
  const startedAt = nowMs();
  const deadlineAt = startedAt + timeBudgetMs;
  const budgetLlm = withDeadline(deps.llm, deadlineAt, nowMs);
  const nowIso = () => new Date(nowMs()).toISOString();

  // 1. Submission record (before expensive work).
  const submissionId = newId();
  const accessToken = deps.accessTokenFactory ? deps.accessTokenFactory() : await generateAccessToken();
  const accessTokenHash = await hashAccessToken(accessToken);

  await deps.repository.createSubmission({
    id: submissionId,
    linkedin_url: input.linkedin_url,
    github_username: input.github_username,
    portfolio_url: input.portfolio_url,
    bio: input.bio,
    access_token_hash: accessTokenHash,
  });

  // 2. Exposure Intelligence Engine — normalize and collect evidence.
  const collector = deps.collectEvidence ?? collectEvidence;
  const evidenceResult = await collector(input, submissionId, {
    ...deps.evidenceOptions,
    newId,
    now: nowIso,
  });

  // 3. Three parallel specialist agents (partial failures are recorded, not thrown).
  const specialistResult = await runSpecialists(
    {
      input,
      evidence: evidenceResult.evidence,
      limitations: evidenceResult.limitations,
    },
    budgetLlm,
    { newId },
  );

  if (specialistResult.succeeded_count === 0) {
    const failedStatus = Object.fromEntries(
      AGENT_CATEGORIES.map((category) => [
        category,
        {
          status: 'failed',
          finding_count: 0,
          error: specialistResult.status[category]?.error ?? 'Specialist failed.',
        },
      ]),
    ) as Record<string, SpecialistStatus>;
    try {
      await deps.repository.markSubmissionFailed?.(submissionId, {
        evidence_items: evidenceResult.evidence,
        analysis_meta: {
          test_fixture: false,
          partial: true,
          status: 'failed_all_specialists',
          specialist_status: failedStatus,
          retrieval: evidenceResult.retrieval,
          limitations: [...evidenceResult.limitations, ...specialistResult.limitations],
        },
      });
    } catch {
      // Best-effort failure metadata only; the primary error is reported below.
    }
    throw new UpstreamError(
      'All three specialist agents failed, so no exposure analysis could be produced. Check the server LLM configuration and try again.',
      'specialists_unavailable',
    );
  }

  // 4–5. Deterministic code gate + independent AI Auditor. Rejections are preserved.
  const audit = await auditFindings(specialistResult.findings, evidenceResult.evidence, budgetLlm);
  const accepted = acceptedOnly(audit.findings);

  // 6. Correlation analysis on accepted findings only. Failure never fabricates pairs.
  let correlations: CorrelationRecord[] = [];
  let correlationStatus: CorrelationStatus = 'skipped_insufficient_findings';
  const limitations: string[] = [
    ...evidenceResult.limitations,
    ...specialistResult.limitations,
    ...(audit.limitation ? [audit.limitation] : []),
  ];

  if (accepted.length >= 2) {
    try {
      correlations = await findCorrelations(accepted, budgetLlm, evidenceResult.evidence);
      correlationStatus = 'completed';
    } catch (error) {
      correlations = [];
      correlationStatus = 'failed';
      limitations.push(
        `Correlation analysis failed (${safeErrorMessage(error, 180)}). No correlation pairs were produced, so every accepted finding is scored with the base 1.0 multiplier and no compound risk is shown.`,
      );
    }
  }

  // 7. Deterministic Risk Engine — pure code, no model calls.
  const scoring = computeScores(accepted, correlations);
  const scoredById = new Map(scoring.findings.map((finding) => [finding.id, finding]));

  const scoredFindings: ScoredFinding[] = audit.findings.map((finding) => {
    if (finding.status === 'accepted') {
      const scored = scoredById.get(finding.id);
      if (!scored) throw new AppError('Internal scoring inconsistency: accepted finding was not scored.');
      return {
        ...finding,
        contribution: scored.contribution,
        correlation_multiplier: scored.correlation_multiplier,
        severity_weight: scored.severity_weight,
      };
    }
    return {
      ...finding,
      contribution: null,
      correlation_multiplier: null,
      severity_weight: null,
    };
  });

  const findingRecords: FindingRecord[] = scoredFindings.map((finding) => ({
    ...finding,
    submission_id: submissionId,
  }));

  const rawCount = specialistResult.raw_count;
  const acceptedCount = accepted.length;

  const githubIncomplete =
    evidenceResult.retrieval.github.status === 'partial' || evidenceResult.retrieval.github.status === 'failed';
  const portfolioIncomplete =
    input.portfolio_url !== null &&
    (evidenceResult.retrieval.portfolio.status === 'failed' || evidenceResult.retrieval.portfolio.status === 'partial');
  const partial =
    specialistResult.failed_count > 0 ||
    audit.audit_status === 'failed_fail_closed' ||
    correlationStatus === 'failed' ||
    githubIncomplete ||
    portfolioIncomplete;

  const analysisMeta: AnalysisMeta = {
    test_fixture: false,
    partial,
    specialist_status: specialistResult.status,
    audit_status: audit.audit_status,
    correlation_status: correlationStatus,
    scoring_status: 'completed',
    retrieval: evidenceResult.retrieval,
    limitations: Array.from(new Set(limitations)),
  };

  // 8. Persist findings (accepted AND rejected), correlations, score, and metadata.
  await deps.repository.persistAssessment({
    submission_id: submissionId,
    evidence: evidenceResult.evidence,
    analysis_meta: analysisMeta,
    findings: findingRecords,
    correlations,
    score: {
      total_score: scoring.total_score,
      raw_count: rawCount,
      accepted_count: acceptedCount,
    },
  });

  const payload: Payload = {
    submission_id: submissionId,
    findings: findingRecords,
    correlations,
    total_score: scoring.total_score,
    raw_total: scoring.raw_total,
    raw_count: rawCount,
    accepted_count: acceptedCount,
    evidence: evidenceResult.evidence,
    analysis_meta: analysisMeta,
    access_token: accessToken,
  };

  return payload;
}

/** Used by the standalone auditor / correlation HTTP wrappers for audit-status typing. */
export type { AuditStatus };
