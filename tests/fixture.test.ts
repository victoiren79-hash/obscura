import { describe, expect, it } from 'vitest';
import { buildDemoFixture } from '../src/demoFixture.js';
import { computeWhatIf, getAcceptedFindings, formatScore } from '../src/scoring.js';
import { deterministicGate } from '../supabase/functions/_shared/auditor.ts';
import { computeScores } from '../supabase/functions/_shared/scoring.ts';
import type { AcceptedFinding } from '../supabase/functions/_shared/types.ts';

describe('labeled demo test fixture', () => {
  it('is explicitly labeled as test data at the top level, in metadata, and in limitations', () => {
    const fixture = buildDemoFixture();
    expect(fixture.is_test_fixture).toBe(true);
    expect(fixture.analysis_meta.test_fixture).toBe(true);
    expect(fixture.analysis_meta.limitations[0]).toMatch(/^TEST FIXTURE/);
    expect(fixture.analysis_meta.limitations[0]).toContain('No live retrieval, model calls, or database writes occurred');
    expect(fixture.analysis_meta.test_fixture).not.toBe(false);
    expect(fixture.runner).toBeUndefined();
    expect(fixture.access_token).toBeUndefined();
  });

  it('demonstrates the full Auditor story: raw, confirmed, code-gate rejections, and model rejections', () => {
    const fixture = buildDemoFixture();
    expect(fixture.raw_count).toBe(10);
    expect(fixture.accepted_count).toBe(6);
    expect(fixture.findings).toHaveLength(10);

    const accepted = fixture.findings.filter((finding) => finding.status === 'accepted');
    const rejected = fixture.findings.filter((finding) => finding.status === 'rejected');
    expect(accepted).toHaveLength(6);
    expect(rejected).toHaveLength(4);

    const gateRejected = rejected.filter((finding) => finding.rejection_reason === 'no verifiable source');
    expect(gateRejected).toHaveLength(2);
    expect(gateRejected.map((finding) => finding.source_reference)).toEqual(['general knowledge', 'assumed']);

    const auditorRejected = rejected.filter((finding) => finding.rejection_reason !== 'no verifiable source');
    expect(auditorRejected).toHaveLength(2);
    expect(auditorRejected.every((finding) => finding.rejection_reason.length > 20)).toBe(true);
    expect(auditorRejected.map((finding) => finding.claim).join(' ')).toContain('outdated Argo CD');
    expect(auditorRejected.map((finding) => finding.claim).join(' ')).toContain('admin panel');

    for (const finding of rejected) {
      expect(finding.contribution).toBeNull();
      expect(finding.rejection_reason).toBeTruthy();
    }
  });

  it('has all three specialist categories represented and reported as succeeded', () => {
    const fixture = buildDemoFixture();
    const categories = new Set(fixture.findings.map((finding) => finding.agent_category));
    expect([...categories].sort()).toEqual(['identity_osint', 'social_engineering', 'technical_infra']);
    expect(fixture.analysis_meta.specialist_status).toEqual({
      identity_osint: { status: 'succeeded', finding_count: 3, error: null },
      social_engineering: { status: 'succeeded', finding_count: 3, error: null },
      technical_infra: { status: 'succeeded', finding_count: 4, error: null },
    });
    for (const category of categories) {
      expect(fixture.findings.filter((finding) => finding.agent_category === category).length).toBeGreaterThanOrEqual(3);
    }
  });

  it('cites collected evidence for every accepted finding and matches the code gate', () => {
    const fixture = buildDemoFixture();
    const refs = new Set(fixture.evidence.map((item) => item.source_reference));
    for (const finding of fixture.findings) {
      if (finding.status === 'accepted') expect(refs.has(finding.source_reference)).toBe(true);
    }
    const gate = deterministicGate(
      fixture.findings.map((finding) => ({ ...finding })),
      refs,
    );
    // All 6 accepted + 2 auditor-rejected findings pass the code gate; exactly
    // the 2 placeholder ones are rejected by it.
    expect(gate.surviving).toHaveLength(8);
    expect(gate.rejected).toHaveLength(2);
    expect(gate.rejected.every((entry) => entry.rejection_reason === 'no verifiable source')).toBe(true);
  });

  it('scores accepted findings identically to the backend deterministic engine', () => {
    const fixture = buildDemoFixture();
    const accepted = getAcceptedFindings(fixture.findings);
    expect(accepted).toHaveLength(6);

    const backend = computeScores(accepted as unknown as AcceptedFinding[], fixture.correlations);

    for (const scored of backend.findings) {
      const fixtureFinding = fixture.findings.find((finding) => finding.id === scored.id);
      expect(fixtureFinding).toBeDefined();
      expect(fixtureFinding.severity_weight).toBe(scored.severity_weight);
      expect(fixtureFinding.correlation_multiplier).toBe(scored.correlation_multiplier);
      expect(fixtureFinding.contribution).toBe(scored.contribution);
    }
    expect(fixture.raw_total).toBe(backend.raw_total);
    expect(fixture.raw_total).toBe(188.5);
    expect(fixture.total_score).toBeCloseTo(backend.total_score, 12);
    expect(formatScore(fixture.total_score)).toBe('25.1');

    const byId = Object.fromEntries(fixture.findings.map((finding) => [finding.id, finding]));
    // 5×4×1.5 = 30 | 4×7×1.5 = 42 | 4×4×1.0 = 16 | 5×7×1.5 = 52.5 | 4×7×1.5 = 42 | 3×2×1.0 = 6
    expect(byId['11111111-1111-4111-8111-111111111101'].contribution).toBe(30);
    expect(byId['11111111-1111-4111-8111-111111111102'].contribution).toBe(42);
    expect(byId['11111111-1111-4111-8111-111111111103'].contribution).toBe(16);
    expect(byId['11111111-1111-4111-8111-111111111104'].contribution).toBe(52.5);
    expect(byId['11111111-1111-4111-8111-111111111105'].contribution).toBe(42);
    expect(byId['11111111-1111-4111-8111-111111111106'].contribution).toBe(6);
  });

  it('contains genuine, specific correlation pairs referencing accepted findings only', () => {
    const fixture = buildDemoFixture();
    const acceptedIds = new Set(getAcceptedFindings(fixture.findings).map((finding) => finding.id));
    expect(fixture.correlations).toHaveLength(2);
    const descriptions = fixture.correlations.map((correlation) => correlation.combined_risk_description);
    for (const correlation of fixture.correlations) {
      expect(acceptedIds.has(correlation.finding_id_a)).toBe(true);
      expect(acceptedIds.has(correlation.finding_id_b)).toBe(true);
      expect(correlation.finding_id_a).not.toBe(correlation.finding_id_b);
      expect(correlation.combined_risk_description.length).toBeGreaterThan(80);
      expect(correlation.combined_risk_description.endsWith('.')).toBe(true);
    }
    expect(descriptions.join(' ')).toContain('Atlas Fleet Console');
    expect(descriptions.join(' ')).toContain('90-day');
    expect(fixture.analysis_meta.correlation_status).toBe('completed');
    expect(fixture.findings.some((finding) => finding.correlation_multiplier === 1.5)).toBe(true);
    expect(fixture.findings.some((finding) => finding.status === 'accepted' && finding.correlation_multiplier === 1.0)).toBe(true);
  });

  it('produces a clear What-If demonstration: fixing the README endpoint finding drops the score', () => {
    const fixture = buildDemoFixture();
    const accepted = getAcceptedFindings(fixture.findings);
    const result = computeWhatIf(
      fixture.raw_total,
      accepted,
      new Set(['11111111-1111-4111-8111-111111111104']),
    );
    expect(result.removedContribution).toBe(52.5);
    expect(result.originalRawTotal).toBe(188.5);
    expect(result.simulatedRawTotal).toBe(136);
    expect(result.simulationActive).toBe(true);
    expect(formatScore(result.originalScore)).toBe('25.1');
    expect(formatScore(result.simulatedScore)).toBe('18.1');

    const restored = computeWhatIf(fixture.raw_total, accepted, new Set());
    expect(restored.simulationActive).toBe(false);
    expect(formatScore(restored.simulatedScore)).toBe('25.1');
  });

  it('has a complete evidence catalog distinguishing submitted and retrieved public items', () => {
    const fixture = buildDemoFixture();
    expect(fixture.evidence).toHaveLength(8);
    expect(new Set(fixture.evidence.map((item) => item.id)).size).toBe(8);
    expect(new Set(fixture.evidence.map((item) => item.source_reference)).size).toBe(8);
    for (const item of fixture.evidence) {
      expect(item.submission_id).toBe(fixture.submission_id);
      expect(item.id).toBeTruthy();
      expect(item.source_type).toBeTruthy();
      expect(item.original_value).toBeTruthy();
      expect(item.source_reference).toBeTruthy();
      expect(item.content).toBeTruthy();
    }
    expect(fixture.evidence.some((item) => item.origin === 'user_supplied')).toBe(true);
    expect(fixture.evidence.some((item) => item.origin === 'retrieved_public')).toBe(true);
    expect(fixture.evidence.find((item) => item.source_type === 'linkedin_url').retrieval_status).toBe('not_retrieved');
    expect(fixture.analysis_meta.retrieval.linkedin.status).toBe('not_retrieved');
    expect(fixture.analysis_meta.retrieval.github.status).toBe('retrieved');
    expect(fixture.analysis_meta.retrieval.portfolio.status).toBe('retrieved');
  });

  it('returns fresh copies so UI mutations cannot corrupt later fixture loads', () => {
    const first = buildDemoFixture();
    first.findings[0].claim = 'mutated';
    first.correlations[0].combined_risk_description = 'mutated';
    first.evidence[0].content = 'mutated';
    first.findings.pop();

    const second = buildDemoFixture();
    expect(second.findings).toHaveLength(10);
    expect(second.findings[0].claim).not.toBe('mutated');
    expect(second.correlations[0].combined_risk_description).not.toBe('mutated');
    expect(second.evidence[0].content).not.toBe('mutated');
    expect(second.raw_count).toBe(10);
    expect(second.accepted_count).toBe(6);
  });
});
