/**
 * Client-side mirror of the deterministic Risk Engine. These constants MUST
 * stay identical to `supabase/functions/_shared/scoring.ts`.
 * Kept as a small duplicated lookup per the build plan so the UI never depends
 * on a cross-runtime import.
 */
export const SEVERITY_WEIGHTS = Object.freeze({
  1: 1,
  2: 2,
  3: 4,
  4: 7,
  5: 10,
});

export const CORRELATION_MULTIPLIER = 1.5;
export const BASE_MULTIPLIER = 1.0;
export const REFERENCE_MAXIMUM = 750;

export function getSeverityWeight(severity) {
  const weight = SEVERITY_WEIGHTS[Number(severity)];
  return typeof weight === 'number' ? weight : SEVERITY_WEIGHTS[3];
}

export function getCorrelatedFindingIds(correlations = []) {
  const ids = new Set();
  if (!Array.isArray(correlations)) return ids;
  for (const correlation of correlations) {
    if (!correlation || typeof correlation !== 'object') continue;
    const a = correlation.finding_id_a;
    const b = correlation.finding_id_b;
    if (typeof a !== 'string' || typeof b !== 'string' || a === b) continue;
    ids.add(a);
    ids.add(b);
  }
  return ids;
}

export function getCorrelationMultiplier(findingId, correlations = []) {
  return getCorrelatedFindingIds(correlations).has(findingId)
    ? CORRELATION_MULTIPLIER
    : BASE_MULTIPLIER;
}

export function getContributionBreakdown(finding, correlations = []) {
  const evidenceQuality = Number(finding?.evidence_quality);
  const severity = Number(finding?.severity);
  const severityWeight = getSeverityWeight(severity);
  const multiplier = getCorrelationMultiplier(finding?.id, correlations);
  const stored =
    typeof finding?.contribution === 'number' && Number.isFinite(finding.contribution)
      ? finding.contribution
      : evidenceQuality * severityWeight * multiplier;
  return {
    evidenceQuality,
    severity,
    severityWeight,
    multiplier,
    stored,
    computed: evidenceQuality * severityWeight * multiplier,
  };
}

export function getAcceptedFindings(findings = []) {
  return Array.isArray(findings)
    ? findings.filter((finding) => finding && finding.status === 'accepted')
    : [];
}

/** total_score = min(100, (raw_total / 750) × 100), clamped at 0. */
export function computeExposureRating(rawTotal) {
  const numeric = Number(rawTotal);
  const safeRaw = Number.isFinite(numeric) ? Math.max(0, numeric) : 0;
  return Math.min(100, (safeRaw / REFERENCE_MAXIMUM) * 100);
}

export function sumContributions(findings = []) {
  return findings.reduce((sum, finding) => {
    const value = Number(finding?.contribution);
    return sum + (Number.isFinite(value) ? value : 0);
  }, 0);
}

/**
 * Fix-preview (What-If) calculation, client-side only.
 * Subtracts the stored contribution of every finding marked as fixed from the
 * original raw total, then recomputes with the same 750 reference maximum.
 */
export function computeWhatIf(rawTotal, acceptedFindings = [], fixedFindingIds = new Set()) {
  const numeric = Number(rawTotal);
  const safeRaw = Number.isFinite(numeric)
    ? Math.max(0, numeric)
    : Math.max(0, sumContributions(acceptedFindings));

  const removedContribution = acceptedFindings.reduce((sum, finding) => {
    if (!fixedFindingIds?.has?.(finding.id)) return sum;
    const value = Number(finding.contribution);
    return sum + (Number.isFinite(value) ? value : 0);
  }, 0);

  const simulatedRawTotal = Math.max(0, safeRaw - removedContribution);

  return {
    originalRawTotal: safeRaw,
    simulatedRawTotal,
    removedContribution,
    originalScore: computeExposureRating(safeRaw),
    simulatedScore: computeExposureRating(simulatedRawTotal),
    simulationActive: removedContribution > 0,
  };
}

export function scoreTone(score) {
  const value = Number(score) || 0;
  if (value < 25) return 'low';
  if (value < 50) return 'moderate';
  if (value < 75) return 'high';
  return 'critical';
}

export function formatScore(score) {
  const value = Number(score);
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toFixed(1);
}

export function formatMultiplier(multiplier) {
  const value = Number(multiplier);
  return (Number.isFinite(value) ? value : 1).toFixed(1);
}

export function formatNumber(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '—';
  return String(Math.round(numeric * 100) / 100);
}
