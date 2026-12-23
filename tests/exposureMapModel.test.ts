import { describe, expect, it } from 'vitest';
import { buildDemoFixture } from '../src/demoFixture.js';
import { getAcceptedFindings } from '../src/scoring.js';
import {
  buildExposureMapModel,
  compactFindingLabel,
  normalizeSeverity,
  severityTier,
} from '../src/graphLayout.js';

describe('crystal exposure map model', () => {
  it('maps the fixture findings into severity-tiered crystal nodes', () => {
    const fixture = buildDemoFixture();
    const findings = getAcceptedFindings(fixture.findings);
    const model = buildExposureMapModel(findings, fixture.correlations);

    expect(model.nodes).toHaveLength(6);
    expect(model.nodes.map((node) => node.tier.word)).toEqual([
      'Medium',
      'Medium',
      'High',
      'Low',
      'High',
      'High',
    ]);
    expect(model.nodes.map((node) => node.number)).toEqual([
      '01',
      '02',
      '03',
      '04',
      '05',
      '06',
    ]);
    expect(model.nodes.map((node) => node.color)).toEqual([
      '#2f5bff',
      '#2f5bff',
      '#d0105a',
      '#0fa3a3',
      '#d0105a',
      '#d0105a',
    ]);

    // Higher-severity crystals sit closer to the subject crystal.
    const radius = (node) => Math.hypot(node.position.x, node.position.y, node.position.z);
    expect(radius(model.nodes[3])).toBeGreaterThan(radius(model.nodes[4]));
    expect(radius(model.nodes[4])).toBeCloseTo(8.2 - 0.8 * 2.4, 6);
  });

  it('derives concise labels from claims without losing readability', () => {
    const fixture = buildDemoFixture();
    const findings = getAcceptedFindings(fixture.findings);
    const model = buildExposureMapModel(findings, fixture.correlations);

    expect(model.nodes.map((node) => node.label)).toEqual([
      'Employer & platform',
      'Portfolio overlap',
      'GitHub profile',
      'Bio invitation',
      'Staging infra',
      'Token workflow',
    ]);
    expect(model.nodes.every((node) => node.label.length <= 24)).toBe(true);
    expect(compactFindingLabel({ claim: 'A claim', short_label: 'Custom label' })).toBe(
      'Custom label',
    );
    expect(compactFindingLabel({ claim: '' }, 2)).toBe('Finding 03');
    expect(
      compactFindingLabel({
        claim: 'The profile photo reveals an office badge reader in the background.',
      }),
    ).toBe('Profile photo office');
  });

  it('normalizes severity and resolves the three visual tiers', () => {
    expect(normalizeSeverity(5)).toBe(1);
    expect(normalizeSeverity(0)).toBe(0);
    expect(normalizeSeverity('not-a-number')).toBe(0);
    expect(severityTier(0.2)).toMatchObject({ word: 'Low', rank: 1 });
    expect(severityTier(0.6)).toMatchObject({ word: 'Medium', rank: 2 });
    expect(severityTier(0.8)).toMatchObject({ word: 'High', rank: 3 });
  });

  it('links only valid, unique correlation pairs and preserves descriptions', () => {
    const fixture = buildDemoFixture();
    const findings = getAcceptedFindings(fixture.findings);
    const duplicate = { ...fixture.correlations[0], id: 'duplicate-pair' };
    const invalid = {
      id: 'missing-node',
      finding_id_a: fixture.correlations[0].finding_id_a,
      finding_id_b: 'does-not-exist',
      combined_risk_description: 'Should be skipped.',
    };
    const self = {
      id: 'self-pair',
      finding_id_a: fixture.correlations[0].finding_id_a,
      finding_id_b: fixture.correlations[0].finding_id_a,
      combined_risk_description: 'Should be skipped.',
    };

    const model = buildExposureMapModel(findings, [
      ...fixture.correlations,
      duplicate,
      invalid,
      self,
    ]);

    expect(model.paths).toHaveLength(2);
    expect(model.paths[0].description).toContain('atlas-deployer service account');
    expect(model.paths[1].description).toContain('90-day deployment-token workflow');
    expect(model.paths.map((path) => path.key)).toEqual(
      fixture.correlations.map((correlation) => correlation.id),
    );
  });

  it('handles empty input safely', () => {
    expect(buildExposureMapModel(undefined, undefined)).toEqual({ nodes: [], paths: [] });
  });
});
