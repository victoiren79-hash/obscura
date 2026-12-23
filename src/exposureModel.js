import {
  AGENT_CATEGORIES,
  AGENT_LABELS,
  AGENT_SHORT_LABELS,
  SEVERITY_LABELS,
} from './constants.js';
import {
  getAcceptedFindings,
  getContributionBreakdown,
  getCorrelatedFindingIds,
} from './scoring.js';

export const DOMAIN_DESCRIPTIONS = Object.freeze({
  identity_osint: 'What identifies you, your employer, and the systems you work on.',
  social_engineering: 'What gives an attacker a credible reason to approach you.',
  technical_infra: 'What exposes infrastructure, entry points, or credential workflows.',
});

const STAGE_ORDER = Object.freeze({
  identity_osint: 1,
  social_engineering: 2,
  technical_infra: 3,
});

function sumStored(entries) {
  return entries.reduce((sum, entry) => sum + entry.breakdown.stored, 0);
}

function maxSeverity(entries) {
  return entries.reduce((max, entry) => Math.max(max, Number(entry.finding.severity) || 0), 0);
}

/**
 * Derive the report model shown around the exposure map. This is presentational
 * grouping only: accepted findings, correlations, and deterministic stored
 * contributions are read as-is, never rewritten or re-scored.
 */
export function buildExposureModel(findings = [], correlations = []) {
  const accepted = getAcceptedFindings(findings);
  const entries = accepted.map((finding, index) => ({
    finding,
    index,
    breakdown: getContributionBreakdown(finding, correlations),
  }));
  const entryById = new Map(entries.map((entry) => [entry.finding.id, entry]));

  const paths = [];
  const seenPathKeys = new Set();
  for (const correlation of Array.isArray(correlations) ? correlations : []) {
    if (!correlation || typeof correlation !== 'object') continue;
    const rawA = entryById.get(correlation.finding_id_a);
    const rawB = entryById.get(correlation.finding_id_b);
    if (!rawA || !rawB || rawA.finding.id === rawB.finding.id) continue;

    const pairKey = [rawA.finding.id, rawB.finding.id].sort().join('::');
    if (seenPathKeys.has(pairKey)) continue;
    seenPathKeys.add(pairKey);

    const ordered = [rawA, rawB].sort((left, right) => {
      const leftOrder = STAGE_ORDER[left.finding.agent_category] ?? 9;
      const rightOrder = STAGE_ORDER[right.finding.agent_category] ?? 9;
      return leftOrder - rightOrder;
    });
    const severity = maxSeverity(ordered);
    paths.push({
      key: correlation.id ?? pairKey,
      number: paths.length + 1,
      correlation,
      description:
        typeof correlation.combined_risk_description === 'string'
          ? correlation.combined_risk_description
          : '',
      entries: ordered,
      contribution: sumStored(ordered),
      severity,
      severityLabel: SEVERITY_LABELS[severity] ?? 'Moderate',
    });
  }

  const correlatedIds = getCorrelatedFindingIds(
    paths.map((path) => path.correlation),
  );
  const correlatedEntries = entries.filter((entry) => correlatedIds.has(entry.finding.id));
  const isolatedEntries = entries.filter((entry) => !correlatedIds.has(entry.finding.id));

  const domainStats = AGENT_CATEGORIES.map((category) => {
    const domainEntries = entries.filter((entry) => entry.finding.agent_category === category);
    return {
      category,
      label: AGENT_LABELS[category],
      shortLabel: AGENT_SHORT_LABELS[category],
      description: DOMAIN_DESCRIPTIONS[category],
      count: domainEntries.length,
      contribution: sumStored(domainEntries),
      severity: maxSeverity(domainEntries),
      entries: domainEntries,
    };
  }).filter((domain) => domain.count > 0);

  const overallSeverity = maxSeverity(entries);

  return {
    entries,
    paths,
    isolated: isolatedEntries,
    domainStats,
    correlatedCount: correlatedEntries.length,
    correlatedContribution: sumStored(correlatedEntries),
    isolatedContribution: sumStored(isolatedEntries),
    overallSeverity,
    overallSeverityLabel: SEVERITY_LABELS[overallSeverity] ?? 'Minimal',
  };
}
