import { describe, expect, it, vi } from 'vitest';
import { InputValidationError, UpstreamError } from '../supabase/functions/_shared/errors.ts';
import { hashAccessToken, runAnalysisPipeline } from '../supabase/functions/_shared/pipeline.ts';
import type { NormalizedInput } from '../supabase/functions/_shared/types.ts';
import {
  FakeLlm,
  InMemoryRepository,
  createRoleLlm,
  detectRole,
  extractFindingIdsFromCorrelationPrompt,
  sequentialIds,
} from './helpers/mocks.ts';
import type { RoleHandler, RoleKey } from './helpers/mocks.ts';

const input: NormalizedInput = {
  linkedin_url: 'https://www.linkedin.com/in/maya-demo',
  github_username: 'maya-demo',
  portfolio_url: 'https://maya.example/',
  bio: 'Senior Platform Engineer at Northstar Robotics. I build the internal Atlas Fleet Console.',
};

const GITHUB_PROFILE = {
  login: 'maya-demo',
  name: 'Maya Chen',
  bio: 'Platform engineer at Northstar Robotics. I build the Atlas Fleet Console.',
  company: 'Northstar Robotics',
  location: 'Lagos',
  blog: 'https://maya.example',
  public_repos: 1,
  followers: 8,
  following: 1,
  created_at: '2020-01-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
  html_url: 'https://github.com/maya-demo',
};

const GITHUB_REPOS = [
  {
    full_name: 'maya-demo/atlas-deploy-kit',
    html_url: 'https://github.com/maya-demo/atlas-deploy-kit',
    description: 'Helm charts and GitHub Actions for the Atlas Fleet Console deployment pipeline.',
    language: 'TypeScript',
    topics: ['kubernetes', 'argocd', 'internal-tools'],
    license: { spdx_id: 'MIT' },
    fork: false,
    archived: false,
    default_branch: 'main',
    stargazers_count: 3,
    forks_count: 0,
    open_issues_count: 0,
    homepage: '',
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2026-11-01T00:00:00Z',
    pushed_at: '2026-11-01T00:00:00Z',
    size: 120,
  },
];

const README_TEXT = `# Atlas Deploy Kit

Deployment pipeline for the internal Atlas Fleet Console.

- Staging Argo CD: https://argocd.staging.northstar-robotics.example
- Kubernetes service account: atlas-deployer
- Staging service-account tokens have a 90-day TTL and are stored in GitHub Actions secrets.
`;

function makeEvidenceFetch() {
  return vi.fn(async (request: string | URL | Request) => {
    const url = String(request);
    if (url === 'https://api.github.com/users/maya-demo') {
      return new Response(JSON.stringify(GITHUB_PROFILE), {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }
    if (url.startsWith('https://api.github.com/users/maya-demo/repos')) {
      return new Response(JSON.stringify(GITHUB_REPOS), {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }
    if (url === 'https://api.github.com/repos/maya-demo/atlas-deploy-kit/readme') {
      return new Response(README_TEXT, {
        status: 200,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }
    if (url === 'https://maya.example/') {
      return new Response(
        '<html><head><title>Maya Chen — Platform Engineer</title></head><body><p>Maya Chen builds the Atlas Fleet Console at Northstar Robotics.</p></body></html>',
        { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } },
      );
    }
    return new Response('not found', { status: 404 });
  });
}

const evidenceOptions = () => ({
  fetchImpl: makeEvidenceFetch() as unknown as typeof fetch,
  resolveHost: async () => ['93.184.216.34'],
  githubToken: null,
});

function rawFinding(
  claim: string,
  source_reference: string,
  evidence_quality: number,
  severity: number,
) {
  return {
    claim,
    source_reference,
    recommended_fix: 'Remove the sensitive detail from the public source.',
    evidence_quality,
    severity,
  };
}

const FINDINGS = {
  osintBio: rawFinding(
    'The bio names Northstar Robotics and the internal Atlas Fleet Console.',
    'bio',
    5,
    3,
  ),
  osintPlaceholder: rawFinding(
    'The developer probably uses a personal email visible in git commit metadata.',
    'general knowledge',
    2,
    2,
  ),
  socialProfile: rawFinding(
    'The public GitHub profile ties the developer to Northstar Robotics, giving a credible pretext.',
    'github_profile:maya-demo',
    4,
    4,
  ),
  socialPortfolio: rawFinding(
    'The portfolio repeats the internal platform name, strengthening impersonation pretexts.',
    'portfolio_page:https://maya.example/',
    4,
    3,
  ),
  techEndpoint: rawFinding(
    'The public README exposes the staging Argo CD hostname and the atlas-deployer service account name.',
    'github_readme:maya-demo/atlas-deploy-kit',
    5,
    4,
  ),
  techToken: rawFinding(
    'The README discloses that staging service-account tokens have a 90-day TTL and live in GitHub Actions secrets.',
    'github_readme:maya-demo/atlas-deploy-kit',
    4,
    4,
  ),
  techOverreach: rawFinding(
    'The repository proves an outdated Argo CD version has a critical remote-code-execution vulnerability.',
    'github_repo:maya-demo/atlas-deploy-kit',
    3,
    5,
  ),
};

const AUDITOR_DECISIONS = [
  { accepted: true, reason: 'The cited bio directly names both the employer and the internal platform.' },
  { accepted: true, reason: 'The public profile explicitly states the employer and role.' },
  { accepted: true, reason: 'The portfolio page directly repeats the employer and platform name.' },
  { accepted: true, reason: 'The README directly lists the staging hostname and service account.' },
  { accepted: true, reason: 'The README explicitly states the 90-day token TTL and secret storage.' },
  {
    accepted: false,
    reason: 'The repository metadata and README state no Argo CD version and provide no vulnerability evidence.',
  },
];

interface SetupOptions {
  overrides?: Partial<Record<RoleKey, RoleHandler>>;
  omit?: RoleKey[];
  initialNow?: number;
  timeBudgetMs?: number;
  newId?: () => string;
}

function fullHandlers(overrides: SetupOptions['overrides'] = {}, omit: RoleKey[] = []): Partial<Record<RoleKey, RoleHandler>> {
  const handlers: Partial<Record<RoleKey, RoleHandler>> = {
    osint: () => JSON.stringify([FINDINGS.osintBio, FINDINGS.osintPlaceholder]),
    social: () => JSON.stringify([FINDINGS.socialProfile, FINDINGS.socialPortfolio]),
    technical: () => JSON.stringify([FINDINGS.techEndpoint, FINDINGS.techToken, FINDINGS.techOverreach]),
    auditor: () => JSON.stringify(AUDITOR_DECISIONS),
    correlation: (request) => {
      const ids = extractFindingIdsFromCorrelationPrompt(request.user);
      expect(ids.length).toBeGreaterThanOrEqual(5);
      return JSON.stringify([
        {
          finding_id_a: ids[0],
          finding_id_b: ids[3],
          combined_risk_description:
            'Naming the Atlas Fleet Console in the bio lets an attacker match the public deployment README’s staging Argo CD host and service account to a real internal system.',
        },
        {
          finding_id_a: ids[1],
          finding_id_b: ids[4],
          combined_risk_description:
            'The profile’s verified employer and role make a pretext about the documented 90-day deployment token workflow appear credible.',
        },
      ]);
    },
    ...overrides,
  };
  for (const role of omit) delete handlers[role];
  return handlers;
}

function setup(options: SetupOptions = {}) {
  const llm = createRoleLlm(fullHandlers(options.overrides, options.omit), { delayMs: 12 });
  const repository = new InMemoryRepository();
  const fetchImpl = makeEvidenceFetch();
  const deps = {
    llm,
    repository,
    evidenceOptions: {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      resolveHost: async () => ['93.184.216.34'],
      githubToken: null as string | null,
    },
    newId: options.newId ?? sequentialIds('id'),
    nowMs: () => options.initialNow ?? 1_800_000_000_000,
    timeBudgetMs: options.timeBudgetMs ?? 60_000,
  };
  return { llm, repository, fetchImpl, deps };
}

describe('full analysis pipeline', () => {
  it('runs the complete pipeline end to end and returns a complete, consistent payload', async () => {
    const { llm, repository, deps, fetchImpl } = setup();

    const payload = await runAnalysisPipeline(input, deps);

    // --- Agent execution: 3 concurrent specialists + auditor + correlation ---
    const roles = llm.calls.map((call) => detectRole(call.system));
    expect(roles.filter((role) => role === 'osint')).toHaveLength(1);
    expect(roles.filter((role) => role === 'social')).toHaveLength(1);
    expect(roles.filter((role) => role === 'technical')).toHaveLength(1);
    expect(roles.filter((role) => role === 'auditor')).toHaveLength(1);
    expect(roles.filter((role) => role === 'correlation')).toHaveLength(1);
    expect(llm.calls).toHaveLength(5);
    expect(llm.maxActive).toBeGreaterThanOrEqual(3);

    // Evidence fetching happened (GitHub profile/repos/README + portfolio).
    expect(fetchImpl).toHaveBeenCalled();

    // --- Payload shape ---
    expect(payload.submission_id).toBe('id-0001');
    expect(payload.raw_count).toBe(7);
    expect(payload.accepted_count).toBe(5);
    expect(payload.findings).toHaveLength(7);
    expect(payload.correlations).toHaveLength(2);
    expect(payload.analysis_meta).toMatchObject({
      test_fixture: false,
      partial: false,
      audit_status: 'completed',
      correlation_status: 'completed',
      scoring_status: 'completed',
    });
    expect(payload.analysis_meta.specialist_status).toEqual({
      identity_osint: { status: 'succeeded', finding_count: 2, error: null },
      social_engineering: { status: 'succeeded', finding_count: 2, error: null },
      technical_infra: { status: 'succeeded', finding_count: 3, error: null },
    });
    expect(payload.analysis_meta.retrieval.linkedin.status).toBe('not_retrieved');
    expect(payload.analysis_meta.retrieval.github.status).toBe('retrieved');
    expect(payload.analysis_meta.retrieval.portfolio.status).toBe('retrieved');
    expect(payload.analysis_meta.limitations).toHaveLength(1);
    expect(payload.analysis_meta.limitations[0]).toContain('LinkedIn page content was not retrieved');

    // --- Rejected findings are preserved ---
    const rejected = payload.findings.filter((finding) => finding.status === 'rejected');
    expect(rejected).toHaveLength(2);
    const gateRejected = rejected.find((finding) => finding.claim.includes('personal email'));
    expect(gateRejected?.rejection_reason).toBe('no verifiable source');
    expect(gateRejected?.agent_category).toBe('identity_osint');
    expect(gateRejected?.source_reference).toBe('general knowledge');
    expect(gateRejected?.contribution).toBeNull();
    const auditorRejected = rejected.find((finding) => finding.claim.includes('remote-code-execution'));
    expect(auditorRejected?.rejection_reason).toContain('no Argo CD version');
    expect(auditorRejected?.agent_category).toBe('technical_infra');
    expect(auditorRejected?.contribution).toBeNull();

    // Gate-rejected findings never reach the Auditor model.
    const auditorPrompt = llm.calls.find((call) => detectRole(call.system) === 'auditor')!.user;
    expect(auditorPrompt).not.toContain('personal email visible in git commit metadata');
    expect(auditorPrompt).toContain('outdated Argo CD version');

    // --- Deterministic scoring: 5 accepted findings; two pairs cover four of them ---
    const accepted = payload.findings.filter((finding) => finding.status === 'accepted');
    expect(accepted).toHaveLength(5);
    // bio + README endpoint are paired; profile + token finding are paired;
    // the portfolio finding is not in a pair and keeps the 1.0 multiplier.
    expect(accepted.map((finding) => finding.correlation_multiplier)).toEqual([1.5, 1.5, 1.0, 1.5, 1.5]);
    // 30 + 42 + (4×4×1.0 = 16) + 52.5 + 42 = 182.5
    expect(accepted.map((finding) => finding.contribution)).toEqual([30, 42, 16, 52.5, 42]);
    expect(payload.raw_total).toBe(182.5);
    expect(payload.total_score).toBeCloseTo((182.5 / 750) * 100, 12);

    // --- Correlations reference accepted findings only, with distinct ids ---
    const acceptedIds = new Set(accepted.map((finding) => finding.id));
    for (const correlation of payload.correlations) {
      expect(acceptedIds.has(correlation.finding_id_a)).toBe(true);
      expect(acceptedIds.has(correlation.finding_id_b)).toBe(true);
      expect(correlation.finding_id_a).not.toBe(correlation.finding_id_b);
      expect(correlation.combined_risk_description.length).toBeGreaterThan(20);
      expect(typeof correlation.id).toBe('string');
    }
    expect(new Set(payload.correlations.map((c) => c.id)).size).toBe(2);

    // --- Evidence catalog ---
    expect(payload.evidence.map((item) => item.source_reference)).toEqual([
      'linkedin_url:https://www.linkedin.com/in/maya-demo',
      'github_username:maya-demo',
      'portfolio_url:https://maya.example/',
      'bio',
      'github_profile:maya-demo',
      'github_repo:maya-demo/atlas-deploy-kit',
      'github_readme:maya-demo/atlas-deploy-kit',
      'portfolio_page:https://maya.example/',
    ]);
    const refs = new Set(payload.evidence.map((item) => item.source_reference));
    for (const finding of accepted) expect(refs.has(finding.source_reference)).toBe(true);

    // --- Persistence: accepted AND rejected findings, correlations, score, metadata ---
    expect(repository.createCalls).toBe(1);
    expect(repository.persistCalls).toBe(1);
    const stored = repository.persisted[0];
    expect(stored.findings).toHaveLength(7);
    expect(stored.findings.filter((finding) => finding.status === 'rejected')).toHaveLength(2);
    expect(stored.findings.filter((finding) => finding.status === 'accepted')).toHaveLength(5);
    expect(stored.correlations).toEqual(payload.correlations);
    expect(stored.score).toEqual({
      total_score: payload.total_score,
      raw_count: 7,
      accepted_count: 5,
    });
    expect(stored.evidence).toEqual(payload.evidence);
    expect(stored.analysis_meta).toEqual(payload.analysis_meta);
    for (const finding of stored.findings) {
      if (finding.status === 'accepted') expect(finding.contribution).toBeGreaterThan(0);
      else expect(finding.contribution).toBeNull();
    }

    // --- Access token: 256-bit capability, only hash persisted ---
    expect(payload.access_token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const submission = repository.submissions.get(payload.submission_id)!;
    expect(submission.access_token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(submission.access_token_hash).toBe(await hashAccessToken(payload.access_token!));
    expect(submission.access_token_hash).not.toBe(payload.access_token);
    expect(JSON.stringify([...repository.submissions.values(), ...repository.persisted])).not.toContain(
      payload.access_token!,
    );
    expect(submission).toMatchObject({
      id: 'id-0001',
      linkedin_url: input.linkedin_url,
      github_username: input.github_username,
      portfolio_url: input.portfolio_url,
      bio: input.bio,
    });
  });

  it('keeps the other specialists and records explicit partial status when one specialist fails', async () => {
    const { llm, repository, deps } = setup({
      overrides: {
        social: () => {
          throw new Error('social model unavailable');
        },
        auditor: () =>
          JSON.stringify([
            { accepted: true, reason: 'The cited bio directly names both the employer and the internal platform.' },
            { accepted: true, reason: 'The README directly lists the staging hostname and service account.' },
            { accepted: true, reason: 'The README explicitly states the 90-day token TTL and secret storage.' },
            {
              accepted: false,
              reason: 'The repository metadata and README state no Argo CD version and provide no vulnerability evidence.',
            },
          ]),
        correlation: (request) => {
          const ids = extractFindingIdsFromCorrelationPrompt(request.user);
          expect(ids).toHaveLength(3);
          return JSON.stringify([
            {
              finding_id_a: ids[0],
              finding_id_b: ids[1],
              combined_risk_description:
                'Naming the Atlas Fleet Console in the bio lets an attacker match the public deployment README’s staging Argo CD host to a real internal system.',
            },
          ]);
        },
      },
    });

    const payload = await runAnalysisPipeline(input, deps);

    expect(payload.analysis_meta.partial).toBe(true);
    expect(payload.analysis_meta.specialist_status.social_engineering.status).toBe('failed');
    expect(payload.analysis_meta.specialist_status.social_engineering.error).toContain('social model unavailable');
    expect(payload.analysis_meta.specialist_status.identity_osint.status).toBe('succeeded');
    expect(payload.analysis_meta.specialist_status.technical_infra.status).toBe('succeeded');
    expect(payload.analysis_meta.audit_status).toBe('completed');
    expect(payload.analysis_meta.correlation_status).toBe('completed');
    expect(payload.analysis_meta.limitations.join(' ')).toContain('Social Engineering agent failed');
    expect(payload.analysis_meta.limitations.join(' ')).toContain('partial');

    // OSINT 2 + Technical 3; Social produced nothing.
    expect(payload.raw_count).toBe(5);
    expect(payload.accepted_count).toBe(3);
    expect(payload.findings.some((finding) => finding.agent_category === 'social_engineering')).toBe(false);
    expect(payload.correlations).toHaveLength(1);
    const scored = payload.findings.filter((finding) => finding.status === 'accepted');
    // bio (correlated): 5×4×1.5 = 30; endpoint (correlated): 5×7×1.5 = 52.5; token (base): 4×7×1 = 28
    expect(scored.map((finding) => finding.correlation_multiplier)).toEqual([1.5, 1.5, 1.0]);
    expect(scored.map((finding) => finding.contribution)).toEqual([30, 52.5, 28]);
    expect(payload.raw_total).toBe(110.5);
    expect(payload.total_score).toBeCloseTo((110.5 / 750) * 100, 12);

    // Auditor only saw the 4 surviving findings from the two successful agents.
    const auditorCall = llm.calls.find((call) => detectRole(call.system) === 'auditor')!;
    expect(auditorCall.user).toContain('FINDINGS TO AUDIT (4, in order)');
    // Social Engineering findings are persisted as absent, not fabricated.
    expect(repository.persisted[0].analysis_meta.specialist_status.social_engineering.status).toBe('failed');
  });

  it('fails the analysis cleanly and records failure metadata when all three specialists fail', async () => {
    const { llm, repository, deps } = setup({
      omit: ['osint', 'social', 'technical', 'auditor', 'correlation'],
      overrides: {
        osint: () => {
          throw new Error('osint down');
        },
        social: () => {
          throw new Error('social down');
        },
        technical: () => {
          throw new Error('technical down');
        },
      },
    });

    await expect(runAnalysisPipeline(input, deps)).rejects.toMatchObject({
      status: 502,
      code: 'specialists_unavailable',
    });
    await expect(runAnalysisPipeline(input, deps)).rejects.toBeInstanceOf(UpstreamError);

    expect(repository.createCalls).toBe(2);
    expect(repository.persistCalls).toBe(0);
    expect(repository.failed).toHaveLength(2);
    expect(repository.failed[0].patch.analysis_meta).toMatchObject({
      partial: true,
      status: 'failed_all_specialists',
    });
    expect(llm.calls.map((call) => detectRole(call.system))).toEqual([
      'osint',
      'social',
      'technical',
      'osint',
      'social',
      'technical',
    ]);
  });

  it('fails CLOSED when the Auditor stage fails: no finding is accepted and correlation is skipped', async () => {
    const { llm, repository, deps } = setup({
      overrides: {
        auditor: () => {
          throw new Error('auditor provider error');
        },
      },
    });

    const payload = await runAnalysisPipeline(input, deps);

    expect(payload.accepted_count).toBe(0);
    expect(payload.raw_count).toBe(7);
    expect(payload.total_score).toBe(0);
    expect(payload.raw_total).toBe(0);
    expect(payload.correlations).toEqual([]);
    expect(payload.analysis_meta.partial).toBe(true);
    expect(payload.analysis_meta.audit_status).toBe('failed_fail_closed');
    expect(payload.analysis_meta.correlation_status).toBe('skipped_insufficient_findings');
    expect(payload.analysis_meta.limitations.join(' ')).toContain('Independent audit stage failed');
    expect(payload.analysis_meta.limitations.join(' ')).toContain('rejected fail-closed');
    expect(payload.findings.every((finding) => finding.status === 'rejected')).toBe(true);
    expect(payload.findings.every((finding) => finding.contribution === null)).toBe(true);
    // Six gate survivors were rejected fail-closed; the placeholder was gate-rejected.
    const failClosed = payload.findings.filter((finding) => finding.rejection_reason?.includes('fail-closed'));
    expect(failClosed).toHaveLength(6);
    expect(payload.findings.find((finding) => finding.rejection_reason === 'no verifiable source')).toBeDefined();
    const correlationCalls = llm.calls.filter((call) => detectRole(call.system) === 'correlation');
    expect(correlationCalls).toHaveLength(0);
    expect(repository.persisted[0].findings).toHaveLength(7);
    expect(repository.persisted[0].findings.every((finding) => finding.status === 'rejected')).toBe(true);
    expect(repository.persisted[0].score).toEqual({ total_score: 0, raw_count: 7, accepted_count: 0 });
  });

  it('records correlation failure without fabricating pairs and scores with the base multiplier', async () => {
    const { repository, deps } = setup({
      overrides: {
        correlation: () => {
          throw new Error('correlation provider error');
        },
      },
    });

    const payload = await runAnalysisPipeline(input, deps);

    expect(payload.accepted_count).toBe(5);
    expect(payload.correlations).toEqual([]);
    expect(payload.analysis_meta.partial).toBe(true);
    expect(payload.analysis_meta.correlation_status).toBe('failed');
    expect(payload.analysis_meta.audit_status).toBe('completed');
    expect(payload.analysis_meta.limitations.join(' ')).toContain('Correlation analysis failed');
    expect(payload.analysis_meta.limitations.join(' ')).toContain('base 1.0 multiplier');
    const accepted = payload.findings.filter((finding) => finding.status === 'accepted');
    expect(accepted.every((finding) => finding.correlation_multiplier === 1.0)).toBe(true);
    // 5×4 + 4×7 + 4×4 + 5×7 + 4×7 = 20 + 28 + 16 + 35 + 28 = 127
    expect(accepted.map((finding) => finding.contribution)).toEqual([20, 28, 16, 35, 28]);
    expect(payload.raw_total).toBe(127);
    expect(payload.total_score).toBeCloseTo((127 / 750) * 100, 12);
    expect(repository.persisted[0].correlations).toEqual([]);
  });

  it('skips the correlation call when no findings are accepted', async () => {
    const { llm, deps } = setup({
      overrides: {
        auditor: () =>
          JSON.stringify(
            Array.from({ length: 6 }, () => ({ accepted: false, reason: 'The cited evidence does not support this claim.' })),
          ),
      },
    });

    const payload = await runAnalysisPipeline(input, deps);

    expect(payload.accepted_count).toBe(0);
    expect(payload.total_score).toBe(0);
    expect(payload.correlations).toEqual([]);
    expect(payload.analysis_meta.audit_status).toBe('completed');
    expect(payload.analysis_meta.correlation_status).toBe('skipped_insufficient_findings');
    expect(payload.analysis_meta.partial).toBe(false);
    expect(llm.calls.filter((call) => detectRole(call.system) === 'correlation')).toHaveLength(0);
    expect(payload.analysis_meta.limitations.join(' ')).not.toContain('Correlation analysis failed');
  });

  it('skips the correlation call when only one finding is accepted', async () => {
    const { llm, deps } = setup({
      overrides: {
        osint: () => JSON.stringify([FINDINGS.osintBio]),
        social: () => '[]',
        technical: () => '[]',
        auditor: () => JSON.stringify([{ accepted: true, reason: 'The bio directly names the employer and internal platform.' }]),
      },
    });

    const payload = await runAnalysisPipeline(input, deps);

    expect(payload.raw_count).toBe(1);
    expect(payload.accepted_count).toBe(1);
    expect(payload.correlations).toEqual([]);
    expect(payload.analysis_meta.correlation_status).toBe('skipped_insufficient_findings');
    expect(payload.findings[0]).toMatchObject({
      status: 'accepted',
      correlation_multiplier: 1.0,
      severity_weight: 4,
      contribution: 20,
    });
    expect(payload.total_score).toBeCloseTo((20 / 750) * 100, 12);
    expect(llm.calls.filter((call) => detectRole(call.system) === 'correlation')).toHaveLength(0);
  });

  it('discloses missing GitHub and portfolio retrieval as partial while still analyzing submitted inputs', async () => {
    const llm = createRoleLlm({
      osint: () =>
        JSON.stringify([
          rawFinding(
            'The submitted LinkedIn URL exposes a public profile slug.',
            'linkedin_url:https://www.linkedin.com/in/maya-demo',
            3,
            1,
          ),
        ]),
      social: () => '[]',
      technical: () => '[]',
      auditor: () => JSON.stringify([{ accepted: true, reason: 'The cited URL itself contains the profile slug.' }]),
    });
    const repository = new InMemoryRepository();
    const fetchImpl = vi.fn(async (request: string | URL | Request) => {
      const url = String(request);
      if (url.startsWith('https://api.github.com/')) return new Response('{}', { status: 404 });
      return new Response('down', { status: 503 });
    });

    const payload = await runAnalysisPipeline(
      { ...input, bio: null },
      {
        llm,
        repository,
        evidenceOptions: {
          fetchImpl: fetchImpl as unknown as typeof fetch,
          resolveHost: async () => ['93.184.216.34'],
          githubToken: null,
        },
        newId: sequentialIds('id'),
        nowMs: () => 1_800_000_000_000,
      },
    );

    expect(payload.analysis_meta.partial).toBe(true);
    expect(payload.analysis_meta.retrieval.github.status).toBe('failed');
    expect(payload.analysis_meta.retrieval.portfolio.status).toBe('failed');
    expect(payload.analysis_meta.limitations.join(' ')).toContain('GitHub user "maya-demo" was not found');
    expect(payload.analysis_meta.limitations.join(' ')).toContain('Portfolio page was not retrieved');
    expect(payload.accepted_count).toBe(1);
    expect(payload.findings[0].source_reference).toBe('linkedin_url:https://www.linkedin.com/in/maya-demo');
    expect(payload.evidence.every((item) => item.origin === 'user_supplied')).toBe(true);
    expect(repository.persisted[0].analysis_meta.partial).toBe(true);
  });

  it('validates input before creating any submission or calling the LLM', async () => {
    const llm = new FakeLlm(() => {
      throw new Error('must not be called');
    });
    const repository = new InMemoryRepository();
    const fetchSpy = vi.fn();

    await expect(
      runAnalysisPipeline(
        { linkedin_url: 'https://www.linkedin.com/in/maya-demo', github_username: '' },
        {
          llm,
          repository,
          evidenceOptions: { fetchImpl: fetchSpy as unknown as typeof fetch },
        },
      ),
    ).rejects.toBeInstanceOf(InputValidationError);

    expect(repository.createCalls).toBe(0);
    expect(llm.calls).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('stops promptly when the overall pipeline time budget is exhausted', async () => {
    const { llm, repository, deps } = setup({ timeBudgetMs: 1 });
    const started = Date.now();
    await expect(runAnalysisPipeline(input, deps)).rejects.toMatchObject({ code: 'specialists_unavailable' });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(llm.calls).toHaveLength(0);
    expect(repository.failed).toHaveLength(1);
    expect(repository.persistCalls).toBe(0);
  });

  it('can be invoked repeatedly with independent submissions and tokens', async () => {
    const newId = sequentialIds('id');
    const first = setup({ newId });
    const one = await runAnalysisPipeline(input, first.deps);
    const second = setup({ newId });
    const two = await runAnalysisPipeline(input, second.deps);
    expect(one.submission_id).not.toBe(two.submission_id);
    expect(one.access_token).not.toBe(two.access_token);
    expect(one.total_score).toBe(two.total_score);
  });
});
