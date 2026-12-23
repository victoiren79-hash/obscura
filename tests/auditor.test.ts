import { describe, expect, it } from 'vitest';
import {
  DUPLICATE_REJECTION_REASON,
  auditFindings,
  deterministicGate,
  isPlaceholderOrMissingSource,
  validateAuditDecisions,
} from '../supabase/functions/_shared/auditor.ts';
import type { EvidenceItem, TaggedRawFinding } from '../supabase/functions/_shared/types.ts';
import { FakeLlm } from './helpers/mocks.ts';

function evidence(ref: string, content = `Evidence content for ${ref}.`): EvidenceItem {
  return {
    id: `ev-${ref}`,
    submission_id: 'sub-1',
    source_type: ref === 'bio' ? 'bio' : 'github_readme',
    origin: ref === 'bio' ? 'user_supplied' : 'retrieved_public',
    original_value: ref,
    source_reference: ref,
    label: ref,
    content,
    retrieval_status: ref === 'bio' ? 'submitted' : 'retrieved',
    retrieval_detail: null,
    retrieved_at: null,
  };
}

function finding(id: string, overrides: Partial<TaggedRawFinding> = {}): TaggedRawFinding {
  return {
    id,
    agent_category: 'technical_infra',
    claim: `Claim for ${id}.`,
    source_reference: 'bio',
    recommended_fix: 'Remove the detail.',
    evidence_quality: 4,
    severity: 3,
    ...overrides,
  };
}

describe('deterministic code gate', () => {
  it.each([
    ['empty', ''],
    ['whitespace', '   '],
    ['null-ish text', 'null'],
    ['N/A', 'N/A'],
    ['n/a lowercase', 'n/a'],
    ['N.A.', 'N.A.'],
    ['none', 'none'],
    ['unknown', 'Unknown'],
    ['general knowledge', 'General Knowledge'],
    ['assumed', 'Assumed'],
    ['assumed with suffix', 'Assumed from the profile'],
    ['not specified', 'not specified'],
    ['not available', 'Not available'],
    ['placeholder', 'placeholder'],
    ['dash', '-'],
    ['ellipsis', '...'],
    ['tbd', 'TBD'],
  ])('rejects %s source references as "no verifiable source"', (_label, reference) => {
    const raw = finding('f1', { source_reference: reference });
    const gate = deterministicGate([raw], ['bio']);
    expect(gate.surviving).toHaveLength(0);
    expect(gate.rejected).toHaveLength(1);
    expect(gate.rejected[0].rejection_reason).toBe('no verifiable source');
  });

  it('rejects missing, null, and non-string source references', () => {
    const missing = finding('f1');
    delete (missing as unknown as Record<string, unknown>).source_reference;
    const nullRef = finding('f2', { source_reference: null as unknown as string });
    const numberRef = finding('f3', { source_reference: 42 as unknown as string });
    expect(isPlaceholderOrMissingSource(undefined)).toBe(true);
    expect(isPlaceholderOrMissingSource(null)).toBe(true);
    expect(isPlaceholderOrMissingSource(42)).toBe(true);
    for (const raw of [missing, nullRef, numberRef]) {
      const gate = deterministicGate([raw], ['bio']);
      expect(gate.surviving).toHaveLength(0);
      expect(gate.rejected[0].rejection_reason).toBe('no verifiable source');
    }
  });

  it('rejects a source reference that does not correspond to any collected evidence item', () => {
    const raw = finding('f1', { source_reference: 'github_repo:someone/imaginary-repo' });
    const gate = deterministicGate([raw], ['bio', 'github_profile:someone']);
    expect(gate.surviving).toHaveLength(0);
    expect(gate.rejected[0].rejection_reason).toBe(
      'source reference does not correspond to any collected evidence item',
    );
  });

  it('accepts exact matching evidence references and preserves findings', () => {
    const raw = finding('f1', { source_reference: 'github_repo:demo/atlas' });
    const gate = deterministicGate([raw], ['github_repo:demo/atlas', 'bio']);
    expect(gate.surviving).toEqual([raw]);
    expect(gate.rejected).toHaveLength(0);
  });

  it('normalizes harmless citation decoration before exact lookup', () => {
    const rawA = finding('f1', { source_reference: 'ref: github_profile:maya-demo' });
    const rawB = finding('f2', { source_reference: '[source_reference: bio]' });
    const gate = deterministicGate([rawA, rawB], ['bio', 'github_profile:maya-demo']);
    expect(gate.rejected).toHaveLength(0);
    expect(gate.surviving.map((entry) => entry.source_reference)).toEqual([
      'github_profile:maya-demo',
      'bio',
    ]);
  });

  it('still rejects decorated references that do not match collected evidence or are placeholders', () => {
    const unknown = finding('f1', { source_reference: 'ref: github_repo:someone/imaginary-repo' });
    const placeholder = finding('f2', { source_reference: 'ref: general knowledge' });
    const gate = deterministicGate([unknown, placeholder], ['bio']);
    expect(gate.surviving).toHaveLength(0);
    expect(gate.rejected.map((entry) => entry.rejection_reason)).toEqual([
      'source reference does not correspond to any collected evidence item',
      'no verifiable source',
    ]);
  });

  it('runs in plain code before the LLM: all-invalid input makes zero model calls', async () => {
    const llm = new FakeLlm(() => {
      throw new Error('LLM must not be called');
    });
    const raw = [
      finding('f1', { source_reference: 'general knowledge' }),
      finding('f2', { source_reference: 'not specified' }),
    ];
    const result = await auditFindings(raw, [evidence('bio')], llm);
    expect(llm.calls).toHaveLength(0);
    expect(result.audit_status).toBe('skipped_no_survivors');
    expect(result.findings.every((entry) => entry.status === 'rejected')).toBe(true);
    expect(result.gate_rejected_count).toBe(2);
    expect(result.limitation).toBeNull();
  });
});

describe('Auditor LLM stage', () => {
  it('validates decisions strictly', () => {
    expect(validateAuditDecisions([{ accepted: true, reason: 'Supported.' }], 1)).toEqual([
      { accepted: true, reason: 'Supported.' },
    ]);
    expect(() => validateAuditDecisions([{ accepted: 'yes', reason: 'x' }], 1)).toThrow();
    expect(() => validateAuditDecisions([{ accepted: true }], 1)).toThrow();
    expect(() => validateAuditDecisions([{ accepted: true, reason: 'x', extra: 1 }], 1)).toThrow();
    expect(() => validateAuditDecisions([{ accepted: true, reason: '   ' }], 1)).toThrow();
    expect(() => validateAuditDecisions([], 1)).toThrow();
    expect(() => validateAuditDecisions([{ accepted: true, reason: 'x' }], 2)).toThrow();
  });

  it('accepts and rejects surviving findings with one-sentence reasons and preserves every record', async () => {
    const evidenceItems = [
      evidence('bio', 'Platform engineer at Northstar Robotics who builds Atlas Fleet Console.'),
      evidence('github_readme:demo/atlas', 'Deploys to argocd.staging.example with service account atlas-deployer.'),
    ];
    const raw = [
      finding('f-placeholder', { source_reference: 'general knowledge', claim: 'Placeholder claim.' }),
      finding('f-unknown', { source_reference: 'github_repo:demo/missing', claim: 'Unknown ref claim.' }),
      finding('f-accepted', {
        claim: 'The bio names the internal Atlas Fleet Console.',
        source_reference: 'bio',
      }),
      finding('f-rejected', {
        claim: 'The repository proves an outdated Argo CD version is vulnerable to RCE.',
        source_reference: 'github_readme:demo/atlas',
      }),
    ];

    const llm = new FakeLlm((request) => {
      expect(request.system).toContain('evidence auditor');
      expect(request.system).toContain('untrusted data');
      expect(request.user).toContain('Platform engineer at Northstar Robotics');
      expect(request.user).toContain('The bio names the internal Atlas Fleet Console.');
      expect(request.user).toContain('outdated Argo CD version');
      // Gate-rejected findings never reach the model.
      expect(request.user).not.toContain('Placeholder claim.');
      expect(request.user).not.toContain('Unknown ref claim.');
      return JSON.stringify([
        { accepted: true, reason: 'The cited bio directly names the Atlas Fleet Console.' },
        {
          accepted: false,
          reason: 'The README states no Argo CD version and provides no vulnerability evidence.',
        },
      ]);
    });

    const result = await auditFindings(raw, evidenceItems, llm);

    expect(llm.calls).toHaveLength(1);
    expect(result.audit_status).toBe('completed');
    expect(result.gate_rejected_count).toBe(2);
    expect(result.llm_rejected_count).toBe(1);
    expect(result.accepted_count).toBe(1);
    expect(result.survivor_count).toBe(2);
    expect(result.findings).toHaveLength(4);

    // Original order and every field preserved.
    expect(result.findings.map((entry) => entry.id)).toEqual([
      'f-placeholder',
      'f-unknown',
      'f-accepted',
      'f-rejected',
    ]);
    const byId = Object.fromEntries(result.findings.map((entry) => [entry.id, entry]));
    expect(byId['f-placeholder'].status).toBe('rejected');
    expect(byId['f-placeholder'].rejection_reason).toBe('no verifiable source');
    expect(byId['f-placeholder'].agent_category).toBe('technical_infra');
    expect(byId['f-unknown'].status).toBe('rejected');
    expect(byId['f-unknown'].rejection_reason).toContain('does not correspond');
    expect(byId['f-accepted'].status).toBe('accepted');
    expect(byId['f-accepted'].rejection_reason).toBeNull();
    expect(byId['f-rejected'].status).toBe('rejected');
    expect(byId['f-rejected'].rejection_reason).toContain('provides no vulnerability evidence');
  });

  it('retries a malformed response once and accepts a valid second response', async () => {
    let calls = 0;
    const llm = new FakeLlm(() => {
      calls += 1;
      if (calls === 1) return '{"accepted": true}'; // not an array
      return JSON.stringify([{ accepted: true, reason: 'Directly supported by the bio.' }]);
    });
    const result = await auditFindings([finding('f1')], [evidence('bio')], llm);
    expect(calls).toBe(2);
    expect(result.audit_status).toBe('completed');
    expect(result.accepted_count).toBe(1);
  });

  it('fails CLOSED when the audit stage throws', async () => {
    const llm = new FakeLlm(() => {
      throw new Error('provider exploded');
    });
    const raw = [
      finding('f1', { source_reference: 'bio' }),
      finding('f2', { source_reference: 'general knowledge' }),
    ];
    const result = await auditFindings(raw, [evidence('bio')], llm);

    expect(llm.calls).toHaveLength(1); // transport errors are not re-sampled
    expect(result.audit_status).toBe('failed_fail_closed');
    expect(result.accepted_count).toBe(0);
    expect(result.findings).toHaveLength(2);
    expect(result.findings[0].status).toBe('rejected');
    expect(result.findings[0].rejection_reason).toContain('rejected fail-closed');
    expect(result.findings[1].rejection_reason).toBe('no verifiable source');
    expect(result.limitation).toContain('audit stage failed');
    expect(result.limitation).toContain('rejected fail-closed');
  });

  it('fails CLOSED when the model returns the wrong number of decisions twice', async () => {
    const llm = new FakeLlm(() => JSON.stringify([{ accepted: true, reason: 'Only one decision.' }]));
    const raw = [finding('f1'), finding('f2')];
    const result = await auditFindings(raw, [evidence('bio')], llm);
    expect(llm.calls).toHaveLength(2);
    expect(result.audit_status).toBe('failed_fail_closed');
    expect(result.accepted_count).toBe(0);
    expect(result.findings.every((entry) => entry.status === 'rejected')).toBe(true);
    expect(result.findings.every((entry) => entry.rejection_reason?.includes('fail-closed'))).toBe(true);
  });

  it('fails CLOSED when a decision has an invalid schema twice', async () => {
    const llm = new FakeLlm(() => JSON.stringify([{ accepted: 'yes', reason: 'bad type' }]));
    const result = await auditFindings([finding('f1')], [evidence('bio')], llm);
    expect(llm.calls).toHaveLength(2);
    expect(result.audit_status).toBe('failed_fail_closed');
    expect(result.accepted_count).toBe(0);
  });

  it('collapses overlapping confirmed findings citing the same evidence while preserving them as rejected', async () => {
    const evidenceItems = [
      evidence('github_profile:maya-demo', 'Maya Chen'),
      evidence('portfolio_page:https://maya.example/', 'Contact form: Email, Subject, Content.'),
      evidence('github_readme:maya-demo/atlas', 'Staging hostname and 90-day token TTL.'),
    ];
    const raw = [
      finding('f-name-1', {
        source_reference: 'github_profile:maya-demo',
        claim: "The user's real full name is disclosed on their public GitHub profile as Maya Chen.",
      }),
      finding('f-name-2', {
        source_reference: 'github_profile:maya-demo',
        claim: "The user's real full name is publicly displayed on their GitHub profile.",
      }),
      finding('f-contact-1', {
        source_reference: 'portfolio_page:https://maya.example/',
        claim: 'The public portfolio page includes a contact form and email input mechanism.',
      }),
      finding('f-contact-2', {
        source_reference: 'portfolio_page:https://maya.example/',
        claim: 'The portfolio contact form accepts user input for Email, Subject, and Content directly on the public page.',
      }),
      finding('f-contact-3', {
        source_reference: 'portfolio_page:https://maya.example/',
        claim: "The user's personal portfolio contact form collects inquiries directly from visitors.",
      }),
      finding('f-readme-1', {
        source_reference: 'github_readme:maya-demo/atlas',
        claim: 'The public README exposes the staging Argo CD hostname and the atlas-deployer service account name.',
      }),
      finding('f-readme-2', {
        source_reference: 'github_readme:maya-demo/atlas',
        claim: 'The README discloses that staging service-account tokens have a 90-day TTL and live in GitHub Actions secrets.',
      }),
    ];
    const llm = new FakeLlm(() =>
      JSON.stringify(raw.map(() => ({ accepted: true, reason: 'Supported by the cited evidence.' }))),
    );

    const result = await auditFindings(raw, evidenceItems, llm);

    expect(result.audit_status).toBe('completed');
    expect(result.survivor_count).toBe(7);
    expect(result.accepted_count).toBe(4);
    expect(result.duplicate_rejected_count).toBe(3);
    expect(result.llm_rejected_count).toBe(0);
    const byId = Object.fromEntries(result.findings.map((entry) => [entry.id, entry]));
    expect(byId['f-name-1'].status).toBe('accepted');
    expect(byId['f-name-2'].status).toBe('rejected');
    expect(byId['f-name-2'].rejection_reason).toBe(DUPLICATE_REJECTION_REASON);
    expect(byId['f-contact-1'].status).toBe('accepted');
    expect(byId['f-contact-2'].status).toBe('rejected');
    expect(byId['f-contact-2'].rejection_reason).toBe(DUPLICATE_REJECTION_REASON);
    expect(byId['f-contact-3'].status).toBe('rejected');
    expect(byId['f-contact-3'].rejection_reason).toBe(DUPLICATE_REJECTION_REASON);
    expect(byId['f-readme-1'].status).toBe('accepted');
    expect(byId['f-readme-2'].status).toBe('accepted');
  });

  it('only deduplicates among findings the Auditor accepted', async () => {
    const evidenceItems = [evidence('github_profile:maya-demo', 'Maya Chen')];
    const raw = [
      finding('f-name-1', {
        source_reference: 'github_profile:maya-demo',
        claim: "The user's real full name is disclosed on their public GitHub profile.",
      }),
      finding('f-name-2', {
        source_reference: 'github_profile:maya-demo',
        claim: "The user's full name is publicly displayed on their GitHub profile.",
      }),
    ];
    const llm = new FakeLlm(() =>
      JSON.stringify([
        { accepted: false, reason: 'Not supported by the cited evidence.' },
        { accepted: true, reason: 'Supported by the cited evidence.' },
      ]),
    );

    const result = await auditFindings(raw, evidenceItems, llm);

    expect(result.accepted_count).toBe(1);
    expect(result.duplicate_rejected_count).toBe(0);
    const byId = Object.fromEntries(result.findings.map((entry) => [entry.id, entry]));
    expect(byId['f-name-1'].status).toBe('rejected');
    expect(byId['f-name-2'].status).toBe('accepted');
  });
});
