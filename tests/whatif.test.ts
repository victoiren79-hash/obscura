import { describe, expect, it } from 'vitest';
import {
  BASE_MULTIPLIER,
  CORRELATION_MULTIPLIER,
  REFERENCE_MAXIMUM,
  SEVERITY_WEIGHTS,
  computeScores as computeBackendScores,
} from '../supabase/functions/_shared/scoring.ts';
import {
  BASE_MULTIPLIER as CLIENT_BASE_MULTIPLIER,
  CORRELATION_MULTIPLIER as CLIENT_CORRELATION_MULTIPLIER,
  REFERENCE_MAXIMUM as CLIENT_REFERENCE_MAXIMUM,
  SEVERITY_WEIGHTS as CLIENT_SEVERITY_WEIGHTS,
  computeExposureRating,
  computeWhatIf,
  formatMultiplier,
  formatNumber,
  formatScore,
  getAcceptedFindings,
  getContributionBreakdown,
  getCorrelationMultiplier,
  scoreTone,
  sumContributions,
} from '../src/scoring.js';

function accepted(id: string, contribution: number, severity = 4, evidence_quality = 4) {
  return {
    id,
    claim: `Claim ${id}`,
    severity,
    evidence_quality,
    contribution,
    status: 'accepted',
  };
}

describe('client scoring mirrors the backend deterministic engine', () => {
  it('uses identical constants', () => {
    expect(CLIENT_SEVERITY_WEIGHTS).toEqual(SEVERITY_WEIGHTS);
    expect(CLIENT_CORRELATION_MULTIPLIER).toBe(CORRELATION_MULTIPLIER);
    expect(CLIENT_BASE_MULTIPLIER).toBe(BASE_MULTIPLIER);
    expect(CLIENT_REFERENCE_MAXIMUM).toBe(REFERENCE_MAXIMUM);
    expect(CLIENT_REFERENCE_MAXIMUM).toBe(750);
  });

  it('computes the same breakdown line shown in FindingPanel', () => {
    const correlations = [{ finding_id_a: 'a', finding_id_b: 'b' }];
    const finding = { id: 'a', evidence_quality: 4, severity: 4, contribution: 42 };
    expect(getContributionBreakdown(finding, correlations)).toMatchObject({
      evidenceQuality: 4,
      severity: 4,
      severityWeight: 7,
      multiplier: 1.5,
      stored: 42,
      computed: 42,
    });
    expect(getCorrelationMultiplier('a', correlations)).toBe(1.5);
    expect(getCorrelationMultiplier('c', correlations)).toBe(1.0);

    const backend = computeBackendScores(
      [
        { ...finding, claim: 'x', source_reference: 'bio', recommended_fix: 'y', agent_category: 'technical_infra', status: 'accepted', rejection_reason: null },
        { id: 'b', claim: 'x', source_reference: 'bio', recommended_fix: 'y', agent_category: 'technical_infra', status: 'accepted', rejection_reason: null, evidence_quality: 5, severity: 3 },
      ],
      [{ finding_id_a: 'a', finding_id_b: 'b', combined_risk_description: 'x' }],
    );
    for (const scored of backend.findings) {
      const client = getContributionBreakdown(scored, correlations);
      expect(client.computed).toBe(scored.contribution);
      expect(client.stored).toBe(scored.contribution);
      expect(client.multiplier).toBe(scored.correlation_multiplier);
      expect(client.severityWeight).toBe(scored.severity_weight);
    }
    expect(backend.total_score).toBeCloseTo(computeExposureRating(backend.raw_total), 12);
  });

  it('formats scores, multipliers, and numbers for display', () => {
    expect(formatScore(24.066666)).toBe('24.1');
    expect(formatScore(100)).toBe('100.0');
    expect(formatMultiplier(1)).toBe('1.0');
    expect(formatMultiplier(1.5)).toBe('1.5');
    expect(formatNumber(52.5)).toBe('52.5');
    expect(formatNumber(42)).toBe('42');
    expect(formatNumber(182.5)).toBe('182.5');
    expect(scoreTone(10)).toBe('low');
    expect(scoreTone(25)).toBe('moderate');
    expect(scoreTone(50)).toBe('high');
    expect(scoreTone(75)).toBe('critical');
  });
});

describe('What-If remediation simulation', () => {
  const findings = [
    accepted('a', 42),
    accepted('b', 30),
    accepted('c', 18),
  ];

  it('subtracts stored contributions from the original raw total and recalculates from 750', () => {
    const rawTotal = sumContributions(findings); // 90
    const result = computeWhatIf(rawTotal, findings, new Set(['a']));
    expect(result.originalRawTotal).toBe(90);
    expect(result.removedContribution).toBe(42);
    expect(result.simulatedRawTotal).toBe(48);
    expect(result.originalScore).toBeCloseTo((90 / 750) * 100, 12);
    expect(result.originalScore).toBeCloseTo(12, 12);
    expect(result.simulatedScore).toBeCloseTo((48 / 750) * 100, 12);
    expect(result.simulatedScore).toBeCloseTo(6.4, 12);
    expect(result.simulationActive).toBe(true);
  });

  it('sums multiple simulated findings and restores the original score when unchecked', () => {
    const two = computeWhatIf(90, findings, new Set(['a', 'c']));
    expect(two.removedContribution).toBe(60);
    expect(two.simulatedRawTotal).toBe(30);
    expect(two.simulatedScore).toBeCloseTo(4, 12);

    const restored = computeWhatIf(90, findings, new Set());
    expect(restored.removedContribution).toBe(0);
    expect(restored.simulationActive).toBe(false);
    expect(restored.simulatedScore).toBeCloseTo(restored.originalScore, 12);
    expect(restored.simulatedScore).toBeCloseTo(12, 12);
  });

  it('clamps the simulated raw total and score at 0', () => {
    const result = computeWhatIf(30, [accepted('a', 50)], new Set(['a']));
    expect(result.simulatedRawTotal).toBe(0);
    expect(result.simulatedScore).toBe(0);
    expect(result.originalScore).toBeCloseTo(4, 12);
  });

  it('caps the original rating at 100 for raw totals over 750', () => {
    const result = computeWhatIf(900, [accepted('a', 900)], new Set());
    expect(result.originalScore).toBe(100);
    expect(result.simulatedScore).toBe(100);
    const reduced = computeWhatIf(900, [accepted('a', 900)], new Set(['a']));
    expect(reduced.simulatedScore).toBe(0);
  });

  it('ignores simulated ids that are not accepted findings', () => {
    const result = computeWhatIf(90, findings, new Set(['rejected-id', 'ghost']));
    expect(result.removedContribution).toBe(0);
    expect(result.simulationActive).toBe(false);
    expect(result.simulatedScore).toBeCloseTo(result.originalScore, 12);
  });

  it('falls back to summing contributions when raw_total is missing or invalid', () => {
    expect(computeWhatIf(undefined, findings, new Set()).originalRawTotal).toBe(90);
    expect(computeWhatIf(Number.NaN, findings, new Set()).originalRawTotal).toBe(90);
  });

  it('handles negative and malformed raw totals safely', () => {
    const result = computeWhatIf(-100, findings, new Set());
    expect(result.originalRawTotal).toBe(0);
    expect(result.originalScore).toBe(0);
  });

  it('does not mutate findings or the simulated set', () => {
    const snapshot = structuredClone(findings);
    const simulated = new Set(['a']);
    computeWhatIf(90, findings, simulated);
    expect(findings).toEqual(snapshot);
    expect([...simulated]).toEqual(['a']);
  });
});

describe('accepted finding selector', () => {
  it('returns only accepted findings and tolerates malformed input', () => {
    const list = [
      { id: 'a', status: 'accepted' },
      { id: 'b', status: 'rejected' },
      null,
      { id: 'c', status: 'accepted' },
    ];
    expect(getAcceptedFindings(list).map((finding) => finding.id)).toEqual(['a', 'c']);
    expect(getAcceptedFindings(null)).toEqual([]);
    expect(getAcceptedFindings(undefined)).toEqual([]);
  });
});
