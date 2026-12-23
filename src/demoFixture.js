import {
  BASE_MULTIPLIER,
  CORRELATION_MULTIPLIER,
  REFERENCE_MAXIMUM,
  SEVERITY_WEIGHTS,
  computeExposureRating,
} from './scoring.js';
import { DEMO_FIXTURE_NOTICE } from './constants.js';

const SUBMISSION_ID = '00000000-0000-4000-8000-000000000001';

const EVIDENCE = [
  {
    id: '33333333-3333-4333-8333-333333333301',
    submission_id: SUBMISSION_ID,
    source_type: 'linkedin_url',
    origin: 'user_supplied',
    original_value: 'https://www.linkedin.com/in/maya-chen-demo',
    source_reference: 'linkedin_url:https://www.linkedin.com/in/maya-chen-demo',
    label: 'Submitted LinkedIn URL (fixture)',
    content:
      'Submitted LinkedIn URL: https://www.linkedin.com/in/maya-chen-demo\nFixture note: LinkedIn profile content is treated as not retrieved. Only the submitted URL itself is evidence.',
    retrieval_status: 'not_retrieved',
    retrieval_detail: 'Test fixture: LinkedIn content intentionally not retrieved.',
    retrieved_at: null,
  },
  {
    id: '33333333-3333-4333-8333-333333333302',
    submission_id: SUBMISSION_ID,
    source_type: 'github_username',
    origin: 'user_supplied',
    original_value: 'maya-chen-demo',
    source_reference: 'github_username:maya-chen-demo',
    label: 'Submitted GitHub username (fixture)',
    content: 'Submitted GitHub username: maya-chen-demo',
    retrieval_status: 'submitted',
    retrieval_detail: null,
    retrieved_at: null,
  },
  {
    id: '33333333-3333-4333-8333-333333333303',
    submission_id: SUBMISSION_ID,
    source_type: 'portfolio_url',
    origin: 'user_supplied',
    original_value: 'https://maya-chen.example/',
    source_reference: 'portfolio_url:https://maya-chen.example/',
    label: 'Submitted portfolio URL (fixture)',
    content: 'Submitted portfolio URL: https://maya-chen.example/',
    retrieval_status: 'submitted',
    retrieval_detail: null,
    retrieved_at: null,
  },
  {
    id: '33333333-3333-4333-8333-333333333304',
    submission_id: SUBMISSION_ID,
    source_type: 'bio',
    origin: 'user_supplied',
    original_value:
      'Senior Platform Engineer at Northstar Robotics. I build the internal Atlas Fleet Console (Kubernetes + Argo CD) and maintain our deployment tooling. Ask me about our staging dashboard.',
    source_reference: 'bio',
    label: 'Submitted bio (fixture)',
    content:
      'Senior Platform Engineer at Northstar Robotics. I build the internal Atlas Fleet Console (Kubernetes + Argo CD) and maintain our deployment tooling. Ask me about our staging dashboard.',
    retrieval_status: 'submitted',
    retrieval_detail: null,
    retrieved_at: null,
  },
  {
    id: '33333333-3333-4333-8333-333333333305',
    submission_id: SUBMISSION_ID,
    source_type: 'github_profile',
    origin: 'retrieved_public',
    original_value: 'https://github.com/maya-chen-demo',
    source_reference: 'github_profile:maya-chen-demo',
    label: 'Public GitHub profile @maya-chen-demo (fixture)',
    content:
      'Public GitHub profile @maya-chen-demo (fictional fixture data)\nDisplay name: Maya Chen\nBio: Platform engineer at Northstar Robotics. Building Atlas Fleet Console tooling.\nCompany: Northstar Robotics\nLocation: Lisbon, Portugal\nBlog/website: https://maya-chen.example\nPublic repositories: 2 | Followers: 14 | Following: 3\nAccount created: 2021-03-14 | Profile updated: 2026-11-02',
    retrieval_status: 'retrieved',
    retrieval_detail: 'Test fixture: simulated public GitHub profile.',
    retrieved_at: '2026-12-21T00:00:00.000Z',
  },
  {
    id: '33333333-3333-4333-8333-333333333306',
    submission_id: SUBMISSION_ID,
    source_type: 'github_repository',
    origin: 'retrieved_public',
    original_value: 'https://github.com/maya-chen-demo/atlas-deploy-kit',
    source_reference: 'github_repo:maya-chen-demo/atlas-deploy-kit',
    label: 'Public GitHub repository — maya-chen-demo/atlas-deploy-kit (fixture)',
    content:
      'Public GitHub repository: maya-chen-demo/atlas-deploy-kit (fictional fixture data)\nDescription: Helm charts and GitHub Actions for deploying the Atlas Fleet Console to staging.\nPrimary language: TypeScript\nTopics: kubernetes, argocd, internal-tools\nLicense: MIT\nFork: no\nArchived: no\nDefault branch: main\nStars: 3 | Forks: 0 | Open issues: 0\nHomepage: (none)\nCreated: 2025-04-02T10:00:00Z | Updated: 2026-11-18T09:30:00Z | Last pushed: 2026-11-18T09:30:00Z',
    retrieval_status: 'retrieved',
    retrieval_detail: 'Test fixture: simulated public repository metadata.',
    retrieved_at: '2026-12-21T00:00:00.000Z',
  },
  {
    id: '33333333-3333-4333-8333-333333333307',
    submission_id: SUBMISSION_ID,
    source_type: 'github_readme',
    origin: 'retrieved_public',
    original_value: 'https://github.com/maya-chen-demo/atlas-deploy-kit#readme',
    source_reference: 'github_readme:maya-chen-demo/atlas-deploy-kit',
    label: 'README — maya-chen-demo/atlas-deploy-kit (fixture)',
    content:
      'README from public GitHub repository maya-chen-demo/atlas-deploy-kit (fictional fixture data):\n# Atlas Deploy Kit\n\nDeployment pipeline for the internal Atlas Fleet Console.\n\n## Staging\n- Argo CD: https://argocd.staging.northstar-robotics.example\n- Kubernetes namespace: atlas-staging\n- Service account: atlas-deployer\n- Tokens: staging service-account tokens have a 90-day TTL and are injected through GitHub Actions secrets.\n\n## Bootstrap\n1. Copy `.env.example` to `.env`.\n2. Set `ARGOCD_AUTH_TOKEN` in repository secrets.\n3. Run `make deploy-staging`.',
    retrieval_status: 'retrieved',
    retrieval_detail: 'Test fixture: simulated public README content.',
    retrieved_at: '2026-12-21T00:00:00.000Z',
  },
  {
    id: '33333333-3333-4333-8333-333333333308',
    submission_id: SUBMISSION_ID,
    source_type: 'portfolio_page',
    origin: 'retrieved_public',
    original_value: 'https://maya-chen.example/',
    source_reference: 'portfolio_page:https://maya-chen.example/',
    label: 'Public portfolio page — https://maya-chen.example/ (fixture)',
    content:
      'Public portfolio page: https://maya-chen.example/ (fictional fixture data)\nPage title: Maya Chen — Platform Engineer\nMeta description: Portfolio of Maya Chen, platform engineer at Northstar Robotics.\nVisible page text:\nMaya Chen\nPlatform engineer at Northstar Robotics.\nI currently build the Atlas Fleet Console, an internal fleet-operations platform, and maintain its Kubernetes deployment tooling.\nSelected writing: Zero-downtime migrations for staging clusters.',
    retrieval_status: 'retrieved',
    retrieval_detail: 'Test fixture: simulated public portfolio page.',
    retrieved_at: '2026-12-21T00:00:00.000Z',
  },
];

const ACCEPTED_DEFINITIONS = [
  {
    id: '11111111-1111-4111-8111-111111111101',
    agent_category: 'identity_osint',
    claim:
      'The bio names a current employer (Northstar Robotics) and an internal platform (Atlas Fleet Console), exposing a precise professional affiliation and system name.',
    source_reference: 'bio',
    recommended_fix:
      'Remove the internal platform name and narrow the employer reference to a generic industry description.',
    evidence_quality: 5,
    severity: 3,
  },
  {
    id: '11111111-1111-4111-8111-111111111102',
    agent_category: 'social_engineering',
    claim:
      'The public GitHub profile confirms the Northstar Robotics affiliation and Atlas Fleet Console work, supplying consistent details for a credible colleague pretext.',
    source_reference: 'github_profile:maya-chen-demo',
    recommended_fix:
      'Remove the employer and internal project names from the public GitHub bio; keep the profile focused on general skills.',
    evidence_quality: 4,
    severity: 4,
  },
  {
    id: '11111111-1111-4111-8111-111111111103',
    agent_category: 'identity_osint',
    claim:
      'The portfolio repeats the employer, internal platform name, and a detailed role description, making cross-source identity matching trivial.',
    source_reference: 'portfolio_page:https://maya-chen.example/',
    recommended_fix:
      "Describe the platform only in generic terms (for example, 'internal operations tooling') and remove the employer–project link.",
    evidence_quality: 4,
    severity: 3,
  },
  {
    id: '11111111-1111-4111-8111-111111111104',
    agent_category: 'technical_infra',
    claim:
      'The public README discloses the staging Argo CD hostname, the atlas-staging namespace, and the atlas-deployer Kubernetes service account used for deployments.',
    source_reference: 'github_readme:maya-chen-demo/atlas-deploy-kit',
    recommended_fix:
      'Remove environment hostnames, namespaces, and service-account identifiers from the public README; move deployment runbooks to a private internal wiki.',
    evidence_quality: 5,
    severity: 4,
  },
  {
    id: '11111111-1111-4111-8111-111111111105',
    agent_category: 'technical_infra',
    claim:
      'The README states that staging service-account tokens have a 90-day TTL and are injected through GitHub Actions secrets, revealing a long-lived credential workflow.',
    source_reference: 'github_readme:maya-chen-demo/atlas-deploy-kit',
    recommended_fix:
      'Replace long-lived staging tokens with short-lived OIDC federation and remove credential-lifecycle details from the public README.',
    evidence_quality: 4,
    severity: 4,
  },
  {
    id: '11111111-1111-4111-8111-111111111106',
    agent_category: 'social_engineering',
    claim:
      "The bio's invitation to 'ask me about our staging dashboard' gives an outsider a natural, specific reason to initiate contact about a real internal system.",
    source_reference: 'bio',
    recommended_fix:
      'Remove the open invitation and any reference to internal dashboards from the public bio.',
    evidence_quality: 3,
    severity: 2,
  },
];

const REJECTED_DEFINITIONS = [
  {
    id: '11111111-1111-4111-8111-111111111107',
    agent_category: 'identity_osint',
    claim:
      'The developer likely uses a personal email address that appears in public git commit metadata.',
    source_reference: 'general knowledge',
    recommended_fix: 'Use a private commit email address.',
    evidence_quality: 2,
    severity: 2,
    rejection_reason: 'no verifiable source',
  },
  {
    id: '11111111-1111-4111-8111-111111111108',
    agent_category: 'social_engineering',
    claim:
      "The GitHub username follows Northstar Robotics' internal employee naming convention.",
    source_reference: 'assumed',
    recommended_fix: 'Choose a username unrelated to internal conventions.',
    evidence_quality: 2,
    severity: 2,
    rejection_reason: 'no verifiable source',
  },
  {
    id: '11111111-1111-4111-8111-111111111109',
    agent_category: 'technical_infra',
    claim:
      'The repository depends on an outdated Argo CD release with a known remote-code-execution vulnerability.',
    source_reference: 'github_repo:maya-chen-demo/atlas-deploy-kit',
    recommended_fix: 'Upgrade Argo CD to the latest patched release.',
    evidence_quality: 3,
    severity: 5,
    rejection_reason:
      'The repository metadata does not state an Argo CD version or confirm any known vulnerability.',
  },
  {
    id: '11111111-1111-4111-8111-111111111110',
    agent_category: 'technical_infra',
    claim: 'The portfolio exposes a password-protected admin panel at /admin.',
    source_reference: 'portfolio_page:https://maya-chen.example/',
    recommended_fix: 'Remove the admin route from the public site.',
    evidence_quality: 2,
    severity: 3,
    rejection_reason:
      'The cited page text does not mention an admin panel, a hidden route, or any access control.',
  },
];

const CORRELATIONS = [
  {
    id: '22222222-2222-4222-8222-222222222201',
    finding_id_a: '11111111-1111-4111-8111-111111111101',
    finding_id_b: '11111111-1111-4111-8111-111111111104',
    combined_risk_description:
      "Naming Atlas Fleet Console in the bio lets an attacker match the public README's staging Argo CD host and atlas-deployer service account to a real internal system.",
  },
  {
    id: '22222222-2222-4222-8222-222222222202',
    finding_id_a: '11111111-1111-4111-8111-111111111102',
    finding_id_b: '11111111-1111-4111-8111-111111111105',
    combined_risk_description:
      "The profile's verified employer and role make the README's 90-day deployment-token workflow a credible basis for a request about staging credentials or a deployment reset.",
  },
];

/**
 * Deterministic, clearly labeled fallback assessment for demos and browser
 * tests. It is never mixed into a live response: the UI only enters this path
 * when the user explicitly chooses "Load labeled test fixture", and every
 * screen carries the TEST FIXTURE label.
 */
export function buildDemoFixture() {
  const correlatedIds = new Set();
  for (const correlation of CORRELATIONS) {
    correlatedIds.add(correlation.finding_id_a);
    correlatedIds.add(correlation.finding_id_b);
  }

  const acceptedScored = ACCEPTED_DEFINITIONS.map((definition) => {
    const severity_weight = SEVERITY_WEIGHTS[definition.severity];
    const correlation_multiplier = correlatedIds.has(definition.id)
      ? CORRELATION_MULTIPLIER
      : BASE_MULTIPLIER;
    return {
      ...definition,
      status: 'accepted',
      rejection_reason: null,
      severity_weight,
      correlation_multiplier,
      contribution:
        definition.evidence_quality * severity_weight * correlation_multiplier,
    };
  });

  const rejected = REJECTED_DEFINITIONS.map((definition) => ({
    ...definition,
    status: 'rejected',
    severity_weight: null,
    correlation_multiplier: null,
    contribution: null,
  }));

  const acceptedById = new Map(acceptedScored.map((finding) => [finding.id, finding]));
  const rejectedById = new Map(rejected.map((finding) => [finding.id, finding]));

  // Raw order matches the pipeline: grouped by agent category, preserving each
  // agent's order and the final accepted/rejected status.
  const orderedFindingIds = [
    '11111111-1111-4111-8111-111111111101', // identity accepted
    '11111111-1111-4111-8111-111111111103', // identity accepted
    '11111111-1111-4111-8111-111111111107', // identity rejected (code gate)
    '11111111-1111-4111-8111-111111111102', // social accepted
    '11111111-1111-4111-8111-111111111106', // social accepted
    '11111111-1111-4111-8111-111111111108', // social rejected (code gate)
    '11111111-1111-4111-8111-111111111104', // technical accepted
    '11111111-1111-4111-8111-111111111105', // technical accepted
    '11111111-1111-4111-8111-111111111109', // technical rejected (Auditor)
    '11111111-1111-4111-8111-111111111110', // technical rejected (Auditor)
  ];

  const findings = orderedFindingIds.map((id) => {
    const base = acceptedById.get(id) ?? rejectedById.get(id);
    return { ...base, submission_id: SUBMISSION_ID };
  });

  const raw_total = acceptedScored.reduce((sum, finding) => sum + finding.contribution, 0);
  const total_score = computeExposureRating(raw_total);

  return {
    submission_id: SUBMISSION_ID,
    is_test_fixture: true,
    findings,
    correlations: CORRELATIONS.map((correlation) => ({ ...correlation })),
    total_score,
    raw_total,
    raw_count: findings.length,
    accepted_count: acceptedScored.length,
    evidence: EVIDENCE.map((item) => ({ ...item })),
    analysis_meta: {
      test_fixture: true,
      partial: false,
      specialist_status: {
        identity_osint: { status: 'succeeded', finding_count: 3, error: null },
        social_engineering: { status: 'succeeded', finding_count: 3, error: null },
        technical_infra: { status: 'succeeded', finding_count: 4, error: null },
      },
      audit_status: 'completed',
      correlation_status: 'completed',
      scoring_status: 'completed',
      retrieval: {
        linkedin: {
          status: 'not_retrieved',
          detail: 'Test fixture: LinkedIn content intentionally not retrieved.',
          item_count: 0,
        },
        github: {
          status: 'retrieved',
          detail: 'Test fixture: simulated public GitHub profile, repository, and README.',
          item_count: 3,
        },
        portfolio: {
          status: 'retrieved',
          detail: 'Test fixture: simulated public portfolio page.',
          item_count: 1,
        },
      },
      limitations: [
        DEMO_FIXTURE_NOTICE,
        'LinkedIn page content was not retrieved; the analysis relies only on the submitted LinkedIn URL, not on profile contents.',
      ],
    },
  };
}

export const DEMO_FIXTURE_CONSTANTS = Object.freeze({
  SUBMISSION_ID,
  REFERENCE_MAXIMUM,
});
