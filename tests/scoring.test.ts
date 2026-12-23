import { describe, expect, it } from 'vitest';
import {
  BASE_MULTIPLIER,
  CORRELATION_MULTIPLIER,
  REFERENCE_MAXIMUM,
  SEVERITY_WEIGHTS,
  computeScores,
} from '../supabase/functions/_shared/scoring.ts';
import type { AcceptedFinding, CorrelationPair } from '../supabase/functions/_shared/types.ts';

function accepted(overrides: Partial<AcceptedFinding> & { id: string }): AcceptedFinding {
  return {
    agent_category: 'technical_infra',
    claim: 'A supported claim.',
    source_reference: 'bio',
    recommended_fix: 'Remove the detail.',
    evidence_quality: 3,
    severity: 3,
    status: 'accepted',
    rejection_reason: null,
    ...overrides,
  };
}

function pair(a: string, b: string): CorrelationPair {
  return {
    finding_id_a: a,
    finding_id_b: b,
    combined_risk_description: 'These two findings combine into a more serious exposure.',
  };
}

describe('deterministic risk engine', () => {
  it('uses the exact locked severity weights and constants', () => {
    expect(SEVERITY_WEIGHTS).toEqual({ 1: 1, 2: 2, 3: 4, 4: 7, 5: 10 });
    expect(REFERENCE_MAXIMUM).toBe(750);
    expect(CORRELATION_MULTIPLIER).toBe(1.5);
    expect(BASE_MULTIPLIER).toBe(1.0);
  });

  it('computes the documented example: 4 × 7 × 1.5 = 42', () => {
    const a = accepted({ id: 'a', evidence_quality: 4, severity: 4 });
    const b = accepted({ id: 'b', evidence_quality: 2, severity: 2 });
    const result = computeScores([a, b], [pair('a', 'b')]);

    const scoredA = result.findings.find((finding) => finding.id === 'a');
    const scoredB = result.findings.find((finding) => finding.id === 'b');
    expect(scoredA?.severity_weight).toBe(7);
    expect(scoredA?.correlation_multiplier).toBe(1.5);
    expect(scoredA?.contribution).toBe(42);
    expect(scoredB?.contribution).toBe(6);
    expect(result.correlation_multiplier_map).toEqual({ a: 1.5, b: 1.5 });
  });

  it('applies 1.5 only to findings in an accepted correlation pair and 1.0 to others', () => {
    const a = accepted({ id: 'a', evidence_quality: 4, severity: 4 });
    const b = accepted({ id: 'b', evidence_quality: 5, severity: 3 });
    const c = accepted({ id: 'c', evidence_quality: 2, severity: 1 });

    const result = computeScores([a, b, c], [pair('a', 'b')]);

    expect(result.findings.map((finding) => [finding.id, finding.contribution])).toEqual([
      ['a', 42],
      ['b', 30],
      ['c', 2],
    ]);
    expect(result.raw_total).toBe(74);
    expect(result.total_score).toBeCloseTo((74 / 750) * 100, 12);
    expect(result.correlation_multiplier_map).toEqual({ a: 1.5, b: 1.5, c: 1.0 });
  });

  it('leaves uncorrelated findings at 1.0 when there are no pairs', () => {
    const a = accepted({ id: 'a', evidence_quality: 3, severity: 4 });
    const result = computeScores([a], []);
    expect(result.findings[0].contribution).toBe(21);
    expect(result.findings[0].correlation_multiplier).toBe(1.0);
    expect(result.correlation_multiplier_map).toEqual({ a: 1.0 });
    expect(result.total_score).toBeCloseTo((21 / 750) * 100, 12);
  });

  it('ignores correlation pairs that reference unknown ids or are self-referencing', () => {
    const a = accepted({ id: 'a', evidence_quality: 5, severity: 5 });
    const result = computeScores(
      [a],
      [pair('a', 'ghost'), pair('a', 'a'), pair('ghost', 'phantom')],
    );
    expect(result.findings[0].contribution).toBe(50);
    expect(result.findings[0].correlation_multiplier).toBe(1.0);
    expect(result.correlation_multiplier_map).toEqual({ a: 1.0 });
  });

  it('caps the overall exposure rating at 100 even when raw_total exceeds 750', () => {
    const findings = Array.from({ length: 11 }, (_, index) =>
      accepted({ id: `f${index + 1}`, evidence_quality: 5, severity: 5 }),
    );
    const pairs = Array.from({ length: 6 }, (_, index) => pair(`f${index * 2 + 1}`, `f${index * 2 + 2}`));
    // f11 is also correlated with f1 so every finding receives the multiplier.
    pairs.push(pair('f11', 'f1'));

    const result = computeScores(findings, pairs);

    expect(result.findings.every((finding) => finding.contribution === 75)).toBe(true);
    expect(result.raw_total).toBe(825);
    expect(result.total_score).toBe(100);
  });

  it('reaches exactly 100 at the 750-point reference maximum', () => {
    const findings = Array.from({ length: 10 }, (_, index) =>
      accepted({ id: `f${index + 1}`, evidence_quality: 5, severity: 5 }),
    );
    const pairs = Array.from({ length: 5 }, (_, index) => pair(`f${index * 2 + 1}`, `f${index * 2 + 2}`));
    const result = computeScores(findings, pairs);
    expect(result.raw_total).toBe(750);
    expect(result.total_score).toBe(100);
  });

  it('does not mutate the input findings', () => {
    const a = accepted({ id: 'a', evidence_quality: 4, severity: 4 });
    const snapshot = structuredClone(a);
    computeScores([a], []);
    expect(a).toEqual(snapshot);
    expect('contribution' in a).toBe(false);
  });

  it('rejects non-integer or out-of-range severity and evidence quality', () => {
    const valid = accepted({ id: 'a' });
    expect(() => computeScores([{ ...valid, severity: 0 }], [])).toThrow(RangeError);
    expect(() => computeScores([{ ...valid, severity: 6 }], [])).toThrow(RangeError);
    expect(() => computeScores([{ ...valid, severity: 3.5 }], [])).toThrow(RangeError);
    expect(() => computeScores([{ ...valid, evidence_quality: 0 }], [])).toThrow(RangeError);
    expect(() => computeScores([{ ...valid, evidence_quality: 6 }], [])).toThrow(RangeError);
    expect(() => computeScores([{ ...valid, evidence_quality: 2.2 }], [])).toThrow(RangeError);
  });

  it('is deterministic: identical inputs produce identical outputs', () => {
    const findings = [
      accepted({ id: 'a', evidence_quality: 5, severity: 5 }),
      accepted({ id: 'b', evidence_quality: 1, severity: 2 }),
    ];
    const first = computeScores(findings, [pair('a', 'b')]);
    const second = computeScores(findings, [pair('a', 'b')]);
    expect(second).toEqual(first);
  });
});
