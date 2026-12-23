import type {
  AcceptedFinding,
  CorrelationPair,
  ScoringResult,
} from './types.ts';

/**
 * Deterministic Risk Engine — pure code. No LLM calls, no network, no
 * model-generated numbers. Keep this lookup identical to `src/scoring.js`.
 */
export const SEVERITY_WEIGHTS: Readonly<Record<number, number>> = Object.freeze({
  1: 1,
  2: 2,
  3: 4,
  4: 7,
  5: 10,
});

export const CORRELATION_MULTIPLIER = 1.5;
export const BASE_MULTIPLIER = 1.0;
export const REFERENCE_MAXIMUM = 750;

export function getSeverityWeight(severity: number): number {
  const weight = SEVERITY_WEIGHTS[severity];
  if (typeof weight !== 'number') {
    throw new RangeError(`Severity must be an integer from 1 to 5; received ${String(severity)}.`);
  }
  return weight;
}

/**
 * `contribution = evidence_quality × severity_weight × correlation_multiplier`
 * `total_score  = min(100, (raw_total / 750) × 100)`
 *
 * A finding receives the 1.5 multiplier only when it belongs to a valid
 * correlation pair whose two endpoints are accepted findings.
 */
export function computeScores<T extends AcceptedFinding>(
  acceptedFindings: T[],
  correlationPairs: CorrelationPair[],
): ScoringResult<T> {
  const acceptedIds = new Set(acceptedFindings.map((finding) => finding.id));

  const correlatedIds = new Set<string>();
  for (const pair of correlationPairs) {
    if (!pair || typeof pair !== 'object') continue;
    const { finding_id_a: a, finding_id_b: b } = pair;
    if (typeof a !== 'string' || typeof b !== 'string') continue;
    if (a === b) continue;
    if (!acceptedIds.has(a) || !acceptedIds.has(b)) continue;
    correlatedIds.add(a);
    correlatedIds.add(b);
  }

  const correlation_multiplier_map: Record<string, number> = {};

  const findings = acceptedFindings.map((finding) => {
    if (!Number.isInteger(finding.evidence_quality) || finding.evidence_quality < 1 || finding.evidence_quality > 5) {
      throw new RangeError(`evidence_quality for ${finding.id} must be an integer from 1 to 5.`);
    }
    if (!Number.isInteger(finding.severity) || finding.severity < 1 || finding.severity > 5) {
      throw new RangeError(`severity for ${finding.id} must be an integer from 1 to 5.`);
    }

    const severity_weight = getSeverityWeight(finding.severity);
    const correlation_multiplier = correlatedIds.has(finding.id)
      ? CORRELATION_MULTIPLIER
      : BASE_MULTIPLIER;
    const contribution = finding.evidence_quality * severity_weight * correlation_multiplier;

    correlation_multiplier_map[finding.id] = correlation_multiplier;

    return {
      ...finding,
      contribution,
      correlation_multiplier,
      severity_weight,
    };
  });

  const raw_total = findings.reduce((sum, finding) => sum + finding.contribution, 0);
  const total_score = Math.min(100, (raw_total / REFERENCE_MAXIMUM) * 100);

  return {
    findings,
    total_score,
    raw_total,
    correlation_multiplier_map,
  };
}
