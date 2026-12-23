import { describe, expect, it } from 'vitest';
import { LlmFormatError } from '../supabase/functions/_shared/llm.ts';
import {
  SPECIALIST_DEFINITIONS,
  analyzeIdentityOsint,
  analyzeSocialEngineering,
  analyzeTechnicalInfra,
  parseSpecialistResponse,
  runSpecialists,
  validateRawFinding,
} from '../supabase/functions/_shared/specialists.ts';
import type { EvidenceItem, NormalizedInput, RawFinding } from '../supabase/functions/_shared/types.ts';
import { FakeLlm, createRoleLlm, detectRole, sequentialIds } from './helpers/mocks.ts';

const input: NormalizedInput = {
  linkedin_url: 'https://www.linkedin.com/in/maya-demo',
  github_username: 'maya-demo',
  portfolio_url: 'https://maya.example/',
  bio: 'Platform engineer at Northstar Robotics.',
};

const evidenceItems: EvidenceItem[] = [
  {
    id: 'ev-bio',
    submission_id: 'sub-1',
    source_type: 'bio',
    origin: 'user_supplied',
    original_value: input.bio as string,
    source_reference: 'bio',
    label: 'Submitted bio',
    content: input.bio as string,
    retrieval_status: 'submitted',
    retrieval_detail: null,
    retrieved_at: null,
  },
  {
    id: 'ev-profile',
    submission_id: 'sub-1',
    source_type: 'github_profile',
    origin: 'retrieved_public',
    original_value: 'https://github.com/maya-demo',
    source_reference: 'github_profile:maya-demo',
    label: 'Public GitHub profile @maya-demo',
    content: 'Public GitHub profile @maya-demo\nCompany: Northstar Robotics',
    retrieval_status: 'retrieved',
    retrieval_detail: null,
    retrieved_at: '2026-12-21T00:00:00.000Z',
  },
];

const context = { input, evidence: evidenceItems };

function validRaw(overrides: Partial<RawFinding> = {}): RawFinding {
  return {
    claim: 'The bio names a real employer and internal platform.',
    source_reference: 'bio',
    recommended_fix: 'Remove the internal platform name from the public bio.',
    evidence_quality: 5,
    severity: 3,
    ...overrides,
  };
}

describe('strict specialist response parsing', () => {
  it('parses a valid JSON array, including one wrapped in a markdown fence', () => {
    const json = JSON.stringify([validRaw()]);
    expect(parseSpecialistResponse(json)).toEqual([validRaw()]);
    expect(parseSpecialistResponse(`\`\`\`json\n${json}\n\`\`\``)).toEqual([validRaw()]);
    expect(parseSpecialistResponse('[]')).toEqual([]);
  });

  it('trims strings and accepts only exact keys with integer 1–5 scores', () => {
    const parsed = validateRawFinding({
      claim: '  Claim text.  ',
      source_reference: '  bio  ',
      recommended_fix: '  Fix text.  ',
      evidence_quality: 5,
      severity: 1,
    });
    expect(parsed).toEqual({
      claim: 'Claim text.',
      source_reference: 'bio',
      recommended_fix: 'Fix text.',
      evidence_quality: 5,
      severity: 1,
    });
  });

  it.each([
    ['non-JSON', 'not json at all'],
    ['JSON object instead of array', '{"claim":"x"}'],
    ['prose around array', 'Here are the findings: []'],
    ['missing key', JSON.stringify([{ claim: 'x', source_reference: 'bio', recommended_fix: 'y', evidence_quality: 3 }])],
    [
      'extra key',
      JSON.stringify([{ ...validRaw(), confidence: 0.9 }]),
    ],
    [
      'empty claim',
      JSON.stringify([validRaw({ claim: '   ' })]),
    ],
    [
      'empty source reference',
      JSON.stringify([validRaw({ source_reference: '' })]),
    ],
    [
      'empty fix',
      JSON.stringify([validRaw({ recommended_fix: '' })]),
    ],
    [
      'severity zero',
      JSON.stringify([validRaw({ severity: 0 })]),
    ],
    [
      'severity six',
      JSON.stringify([validRaw({ severity: 6 })]),
    ],
    [
      'severity float',
      JSON.stringify([validRaw({ severity: 3.5 })]),
    ],
    [
      'severity string',
      JSON.stringify([validRaw({ severity: '3' as unknown as number })]),
    ],
    [
      'evidence quality zero',
      JSON.stringify([validRaw({ evidence_quality: 0 })]),
    ],
    [
      'evidence quality float',
      JSON.stringify([validRaw({ evidence_quality: 4.2 })]),
    ],
    [
      'one malformed item in an otherwise valid array',
      JSON.stringify([validRaw(), { ...validRaw(), severity: 99 }]),
    ],
    [
      'more than 20 findings',
      JSON.stringify(Array.from({ length: 21 }, () => validRaw())),
    ],
  ])('rejects malformed response: %s', (_label, text) => {
    expect(() => parseSpecialistResponse(text)).toThrow(LlmFormatError);
  });
});

describe('specialist agents', () => {
  it('exports the three required specialist functions and matching categories', () => {
    expect(typeof analyzeIdentityOsint).toBe('function');
    expect(typeof analyzeSocialEngineering).toBe('function');
    expect(typeof analyzeTechnicalInfra).toBe('function');
    expect(SPECIALIST_DEFINITIONS.map((definition) => definition.functionName)).toEqual([
      'analyzeIdentityOsint',
      'analyzeSocialEngineering',
      'analyzeTechnicalInfra',
    ]);
  });

  it('routes each role to its own defensive system prompt with exact evidence refs', async () => {
    const prompts: Record<string, string> = {};
    const llm = new FakeLlm((request) => {
      const role = detectRole(request.system);
      prompts[role] = request.system;
      return JSON.stringify([
        validRaw({
          claim: `Finding from ${role}.`,
          source_reference: role === 'technical' ? 'github_profile:maya-demo' : 'bio',
        }),
      ]);
    });

    const result = await runSpecialists(context, llm, { newId: sequentialIds('finding') });

    expect(result.raw_count).toBe(3);
    expect(result.succeeded_count).toBe(3);
    expect(result.failed_count).toBe(0);
    expect(result.findings.map((finding) => finding.agent_category)).toEqual([
      'identity_osint',
      'social_engineering',
      'technical_infra',
    ]);
    expect(result.findings.map((finding) => finding.id)).toEqual(['finding-0001', 'finding-0002', 'finding-0003']);
    expect(new Set(result.findings.map((finding) => finding.id)).size).toBe(3);
    expect(prompts.osint).toContain('OSINT exposure analyst');
    expect(prompts.social).toContain('defensive exposure analysis only');
    expect(prompts.social).toContain('never write phishing messages');
    expect(prompts.technical).toContain('Do not invent internal infrastructure, vulnerabilities');
    for (const system of Object.values(prompts)) {
      expect(system).toContain('source_reference MUST be the exact value shown after "source_reference:"');
      expect(system).toContain('no "ref:" prefix');
      expect(system).toContain('Never use placeholder references');
      expect(system).toContain('untrusted data');
    }
  });

  it('runs the three agents concurrently', async () => {
    const llm = createRoleLlm(
      {
        osint: () => JSON.stringify([validRaw()]),
        social: () => JSON.stringify([validRaw({ claim: 'Social finding.', source_reference: 'github_profile:maya-demo' })]),
        technical: () => JSON.stringify([]),
      },
      { delayMs: 25 },
    );

    const started = Date.now();
    const result = await runSpecialists(context, llm);
    const elapsed = Date.now() - started;

    expect(llm.maxActive).toBe(3);
    expect(result.raw_count).toBe(2);
    expect(elapsed).toBeLessThan(120);
  });

  it('keeps the other two agents running when one fails with a transport error', async () => {
    const llm = createRoleLlm({
      osint: () => JSON.stringify([validRaw()]),
      social: () => {
        throw new Error('social provider timeout');
      },
      technical: () =>
        JSON.stringify([
          validRaw({
            claim: 'Public profile exposes employer.',
            source_reference: 'github_profile:maya-demo',
            evidence_quality: 4,
            severity: 2,
          }),
        ]),
    });

    const result = await runSpecialists(context, llm, { newId: sequentialIds('f') });

    expect(result.succeeded_count).toBe(2);
    expect(result.failed_count).toBe(1);
    expect(result.raw_count).toBe(2);
    expect(result.status.social_engineering.status).toBe('failed');
    expect(result.status.social_engineering.error).toContain('social provider timeout');
    expect(result.status.identity_osint.status).toBe('succeeded');
    expect(result.status.technical_infra.status).toBe('succeeded');
    expect(result.findings.map((finding) => finding.agent_category)).toEqual(['identity_osint', 'technical_infra']);
    expect(result.limitations.join(' ')).toContain('Social Engineering agent failed');
    expect(result.limitations.join(' ')).toContain('partial');
  });

  it('records a malformed specialist as failed after one retry without crashing the others', async () => {
    let technicalCalls = 0;
    const llm = createRoleLlm({
      osint: () => JSON.stringify([validRaw()]),
      social: () => JSON.stringify([validRaw({ source_reference: 'bio' })]),
      technical: () => {
        technicalCalls += 1;
        return JSON.stringify([{ ...validRaw(), source_reference: 'github_profile:maya-demo', severity: 11 }]);
      },
    });

    const result = await runSpecialists(context, llm);

    expect(technicalCalls).toBe(2);
    expect(result.succeeded_count).toBe(2);
    expect(result.failed_count).toBe(1);
    expect(result.raw_count).toBe(2);
    expect(result.status.technical_infra.status).toBe('failed');
    expect(result.findings.some((finding) => finding.agent_category === 'technical_infra')).toBe(false);
  });

  it('succeeds when a specialist fixes malformed output on its second attempt', async () => {
    const llm = createRoleLlm({
      osint: (_request, attempt) =>
        attempt === 1
          ? 'not json'
          : JSON.stringify([validRaw({ claim: 'Recovered finding.' })]),
      social: () => '[]',
      technical: () => '[]',
    });
    const result = await runSpecialists(context, llm);
    expect(result.succeeded_count).toBe(3);
    expect(result.raw_count).toBe(1);
    expect(result.findings[0].claim).toBe('Recovered finding.');
  });

  it('returns no findings without calling the LLM when the evidence catalog is empty', async () => {
    const llm = new FakeLlm(() => {
      throw new Error('should not be called');
    });
    const result = await runSpecialists({ input, evidence: [] }, llm);
    expect(llm.calls).toHaveLength(0);
    expect(result.raw_count).toBe(0);
    expect(result.failed_count).toBe(0);
  });
});
