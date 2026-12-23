export const AGENT_CATEGORIES = [
  'identity_osint',
  'social_engineering',
  'technical_infra',
] as const;

export type AgentCategory = (typeof AGENT_CATEGORIES)[number];

export const AGENT_LABELS: Record<AgentCategory, string> = {
  identity_osint: 'Identity & OSINT',
  social_engineering: 'Social Engineering',
  technical_infra: 'Technical & Infrastructure',
};

export type EvidenceOrigin = 'user_supplied' | 'retrieved_public' | 'inferred';

export type EvidenceSourceType =
  | 'linkedin_url'
  | 'github_username'
  | 'portfolio_url'
  | 'bio'
  | 'github_profile'
  | 'github_organization'
  | 'github_repository'
  | 'github_readme'
  | 'portfolio_page';

export type RetrievalState = 'submitted' | 'retrieved' | 'not_retrieved' | 'failed';

/**
 * Normalized, validated footprint input. `github_username` is canonical lowercase;
 * `portfolio_url` and `bio` are null when omitted.
 */
export interface NormalizedInput {
  linkedin_url: string;
  github_username: string;
  portfolio_url: string | null;
  bio: string | null;
}

/**
 * Structured evidence item. Every item has a unique id, a source type, the
 * original submitted value, and a canonical `source_reference` that agents must
 * cite exactly. `origin` keeps user-supplied facts distinct from public retrieval
 * and (if ever added) inference.
 */
export interface EvidenceItem {
  id: string;
  submission_id: string;
  source_type: EvidenceSourceType;
  origin: EvidenceOrigin;
  original_value: string;
  source_reference: string;
  label: string;
  content: string;
  retrieval_status: RetrievalState;
  retrieval_detail: string | null;
  retrieved_at: string | null;
}

/** Exact specialist finding schema. Both 1–5 fields are integers. */
export interface RawFinding {
  claim: string;
  source_reference: string;
  recommended_fix: string;
  evidence_quality: number;
  severity: number;
}

export interface TaggedRawFinding extends RawFinding {
  id: string;
  agent_category: AgentCategory;
}

export interface AuditedFinding extends TaggedRawFinding {
  status: 'accepted' | 'rejected';
  rejection_reason: string | null;
}

export interface AcceptedFinding extends AuditedFinding {
  status: 'accepted';
  rejection_reason: null;
}

export interface ScoredFindingFields {
  contribution: number | null;
  correlation_multiplier: number | null;
  severity_weight: number | null;
}

export interface ScoredFinding extends AuditedFinding, ScoredFindingFields {}

export interface FindingRecord extends ScoredFinding {
  submission_id: string;
}

export interface CorrelationPair {
  finding_id_a: string;
  finding_id_b: string;
  combined_risk_description: string;
}

export interface CorrelationRecord extends CorrelationPair {
  id: string;
}

export interface ScoringResult<T extends AcceptedFinding = AcceptedFinding> {
  findings: Array<T & {
    contribution: number;
    correlation_multiplier: number;
    severity_weight: number;
  }>;
  total_score: number;
  raw_total: number;
  correlation_multiplier_map: Record<string, number>;
}

export interface EvidenceCollectionResult {
  evidence: EvidenceItem[];
  limitations: string[];
  retrieval: {
    linkedin: RetrievalStatus;
    github: RetrievalStatus;
    portfolio: RetrievalStatus;
  };
}

export interface RetrievalStatus {
  status: 'retrieved' | 'partial' | 'not_retrieved' | 'failed';
  detail: string;
  item_count: number;
}

export interface SpecialistStatus {
  status: 'succeeded' | 'failed';
  finding_count: number;
  error: string | null;
}

export type AuditStatus = 'completed' | 'skipped_no_survivors' | 'failed_fail_closed';
export type CorrelationStatus = 'completed' | 'skipped_insufficient_findings' | 'failed';

export interface AnalysisMeta {
  test_fixture: boolean;
  partial: boolean;
  specialist_status: Record<AgentCategory, SpecialistStatus>;
  audit_status: AuditStatus;
  correlation_status: CorrelationStatus;
  scoring_status: 'completed';
  retrieval: {
    linkedin: RetrievalStatus;
    github: RetrievalStatus;
    portfolio: RetrievalStatus;
  };
  limitations: string[];
}

export interface AnalysisPayload {
  submission_id: string;
  findings: FindingRecord[];
  correlations: CorrelationRecord[];
  total_score: number;
  raw_total: number;
  raw_count: number;
  accepted_count: number;
  evidence: EvidenceItem[];
  analysis_meta: AnalysisMeta;
  /** One-time assessment capability token. Only its SHA-256 hash is stored. */
  access_token?: string;
}

export interface AuditGateRejection {
  finding: TaggedRawFinding;
  rejection_reason: string;
}

export interface AuditResult {
  findings: AuditedFinding[];
  audit_status: AuditStatus;
  gate_rejected_count: number;
  llm_rejected_count: number;
  duplicate_rejected_count: number;
  accepted_count: number;
  limitation: string | null;
  survivor_count: number;
}
