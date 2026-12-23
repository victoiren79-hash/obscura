import { describe, expect, it } from 'vitest';
import { buildDemoFixture } from '../src/demoFixture.js';
import { buildExposureModel } from '../src/exposureModel.js';

describe('exposure report model', () => {
  it('groups the fixture into two correlated paths and two isolated signals', () => {
    const fixture = buildDemoFixture();
    const model = buildExposureModel(fixture.findings, fixture.correlations);

    expect(model.entries).toHaveLength(6);
    expect(model.paths).toHaveLength(2);
    expect(model.isolated.map((entry) => entry.index)).toEqual([1, 3]);
    expect(model.correlatedCount).toBe(4);

    expect(model.paths[0].entries.map((entry) => entry.index)).toEqual([0, 4]);
    expect(model.paths[0].contribution).toBe(82.5);
    expect(model.paths[1].entries.map((entry) => entry.index)).toEqual([2, 5]);
    expect(model.paths[1].contribution).toBe(84);
    expect(model.correlatedContribution).toBe(166.5);
    expect(model.isolatedContribution).toBe(22);
  });

  it('keeps stored contributions and correlation descriptions intact', () => {
    const fixture = buildDemoFixture();
    const model = buildExposureModel(fixture.findings, fixture.correlations);

    expect(model.domainStats.map((domain) => [domain.category, domain.count])).toEqual([
      ['identity_osint', 2],
      ['social_engineering', 2],
      ['technical_infra', 2],
    ]);
    expect(model.paths[0].description).toContain('atlas-deployer service account');
    expect(model.paths[1].description).toContain('90-day deployment-token workflow');
    expect(model.overallSeverityLabel).toBe('High');
  });

  it('handles empty findings and correlations safely', () => {
    const model = buildExposureModel([], []);
    expect(model.entries).toEqual([]);
    expect(model.paths).toEqual([]);
    expect(model.isolated).toEqual([]);
    expect(model.correlatedContribution).toBe(0);
  });
});
