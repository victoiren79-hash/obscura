import { InputValidationError } from './errors.ts';
import { validateRawFinding } from './specialists.ts';
import type {
  AcceptedFinding,
  AgentCategory,
  EvidenceItem,
  EvidenceOrigin,
  EvidenceSourceType,
  RetrievalState,
  TaggedRawFinding,
} from './types.ts';
import { AGENT_CATEGORIES } from './types.ts';

const ORIGINS: EvidenceOrigin[] = ['user_supplied', 'retrieved_public', 'inferred'];
const RETRIEVAL_STATES: RetrievalState[] = ['submitted', 'retrieved', 'not_retrieved', 'failed'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isAgentCategory(value: unknown): value is AgentCategory {
  return typeof value === 'string' && (AGENT_CATEGORIES as readonly string[]).includes(value);
}

export function parseEvidenceItems(raw: unknown): EvidenceItem[] {
  if (!Array.isArray(raw)) {
    throw new InputValidationError(['"evidence" must be an array of evidence items.']);
  }
  return raw.map((entry, index) => {
    const label = `evidence[${index}]`;
    if (!isRecord(entry)) throw new InputValidationError([`${label} must be an object.`]);
    const sourceReference = typeof entry.source_reference === 'string' ? entry.source_reference.trim() : '';
    if (!sourceReference) throw new InputValidationError([`${label}.source_reference must be a non-empty string.`]);
    if (typeof entry.content !== 'string') throw new InputValidationError([`${label}.content must be a string.`]);
    if (typeof entry.origin !== 'string' || !(ORIGINS as string[]).includes(entry.origin)) {
      throw new InputValidationError([`${label}.origin must be one of ${ORIGINS.join(', ')}.`]);
    }
    if (typeof entry.source_type !== 'string' || !entry.source_type.trim()) {
      throw new InputValidationError([`${label}.source_type must be a non-empty string.`]);
    }
    if (typeof entry.retrieval_status !== 'string' || !(RETRIEVAL_STATES as string[]).includes(entry.retrieval_status)) {
      throw new InputValidationError([`${label}.retrieval_status must be one of ${RETRIEVAL_STATES.join(', ')}.`]);
    }
    return {
      id: typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : crypto.randomUUID(),
      submission_id: typeof entry.submission_id === 'string' ? entry.submission_id : 'standalone',
      source_type: entry.source_type as EvidenceSourceType,
      origin: entry.origin as EvidenceOrigin,
      original_value: typeof entry.original_value === 'string' ? entry.original_value : '',
      source_reference: sourceReference,
      label: typeof entry.label === 'string' && entry.label.trim() ? entry.label.trim() : sourceReference,
      content: entry.content,
      retrieval_status: entry.retrieval_status as RetrievalState,
      retrieval_detail: typeof entry.retrieval_detail === 'string' ? entry.retrieval_detail : null,
      retrieved_at: typeof entry.retrieved_at === 'string' ? entry.retrieved_at : null,
    };
  });
}

const RAW_KEYS = ['claim', 'source_reference', 'recommended_fix', 'evidence_quality', 'severity'] as const;

function parseFindingBase(entry: unknown, index: number): {
  id: string;
  agent_category: AgentCategory;
  raw: ReturnType<typeof validateRawFinding>;
} {
  if (!isRecord(entry)) throw new InputValidationError([`findings[${index}] must be an object.`]);
  const allowed = new Set<string>([...RAW_KEYS, 'id', 'agent_category', 'status', 'rejection_reason']);
  const extra = Object.keys(entry).filter((key) => !allowed.has(key));
  if (extra.length > 0) {
    throw new InputValidationError([`findings[${index}] has unexpected key(s): ${extra.join(', ')}.`]);
  }
  if (!isAgentCategory(entry.agent_category)) {
    throw new InputValidationError([
      `findings[${index}].agent_category must be one of ${AGENT_CATEGORIES.join(', ')}.`,
    ]);
  }
  const rawPayload = Object.fromEntries(RAW_KEYS.map((key) => [key, entry[key]]));
  let raw: ReturnType<typeof validateRawFinding>;
  try {
    raw = validateRawFinding(rawPayload, index);
  } catch (error) {
    throw new InputValidationError([
      `findings[${index}] is malformed: ${error instanceof Error ? error.message : 'invalid finding'}`,
    ]);
  }
  const id = typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : crypto.randomUUID();
  return { id, agent_category: entry.agent_category, raw };
}

export function parseTaggedRawFindings(raw: unknown): TaggedRawFinding[] {
  if (!Array.isArray(raw)) throw new InputValidationError(['"findings" must be an array.']);
  const seen = new Set<string>();
  return raw.map((entry, index) => {
    const base = parseFindingBase(entry, index);
    if (seen.has(base.id)) {
      throw new InputValidationError([`findings[${index}].id is duplicated; ids must be unique.`]);
    }
    seen.add(base.id);
    return { ...base.raw, id: base.id, agent_category: base.agent_category };
  });
}

export function parseAcceptedFindings(raw: unknown): AcceptedFinding[] {
  if (!Array.isArray(raw)) throw new InputValidationError(['"accepted_findings" must be an array.']);
  const seen = new Set<string>();
  return raw.map((entry, index) => {
    const base = parseFindingBase(entry, index);
    if (isRecord(entry) && typeof entry.id !== 'string') {
      throw new InputValidationError([`accepted_findings[${index}].id is required.`]);
    }
    if (isRecord(entry) && entry.status !== undefined && entry.status !== 'accepted') {
      throw new InputValidationError([
        `accepted_findings[${index}] has status "${String(entry.status)}"; only accepted findings are allowed.`,
      ]);
    }
    if (seen.has(base.id)) {
      throw new InputValidationError([`accepted_findings[${index}].id is duplicated; ids must be unique.`]);
    }
    seen.add(base.id);
    return {
      ...base.raw,
      id: base.id,
      agent_category: base.agent_category,
      status: 'accepted' as const,
      rejection_reason: null,
    };
  });
}
