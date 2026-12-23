import { describe, expect, it } from 'vitest';
import {
  findCorrelations,
  validateCorrelationItems,
  validateCorrelationPairs,
} from '../supabase/functions/_shared/correlation.ts';
import type { AcceptedFinding, EvidenceItem } from '../supabase/functions/_shared/types.ts';
import { FakeLlm } from './helpers/mocks.ts';

function accepted(id: string, claim = `Claim ${id}.`, reference = 'bio'): AcceptedFinding {
  return {
    id,
    agent_category: 'technical_infra',
    claim,
    source_reference: reference,
    recommended_fix: 'Fix it.',
    evidence_quality: 4,
    severity: 4,
    status: 'accepted',
    rejection_reason: null,
  };
}

function pair(a: string, b: string, description = `Combining ${a} and ${b} is worse.`) {
  return { finding_id_a: a, finding_id_b: b, combined_risk_description: description };
}

describe('correlation validation', () => {
  it('accepts well-formed pair objects', () => {
    expect(validateCorrelationItems([pair('a', 'b')])).toEqual([pair('a', 'b')]);
    expect(validateCorrelationItems([])).toEqual([]);
  });

  it.each([
    ['non-object item', ['nope']],
    ['missing description', [{ finding_id_a: 'a', finding_id_b: 'b' }]],
    ['extra key', [{ ...pair('a', 'b'), confidence: 0.9 }]],
    ['non-string id', [{ finding_id_a: 1, finding_id_b: 'b', combined_risk_description: 'x' }]],
    ['empty id', [{ finding_id_a: ' ', finding_id_b: 'b', combined_risk_description: 'x' }]],
    ['empty description', [pair('a', 'b', '   ')]],
    ['overlong description', [pair('a', 'b', 'x'.repeat(801))]],
  ])('rejects malformed response: %s', (_label, items) => {
    expect(() => validateCorrelationItems(items)).toThrow();
  });

  it('drops pairs that reference ids outside the accepted set', () => {
    const valid = validateCorrelationPairs(
      [pair('a', 'b'), pair('a', 'ghost'), pair('ghost', 'a'), pair('ghost', 'phantom')],
      ['a', 'b', 'c'],
    );
    expect(valid).toEqual([pair('a', 'b')]);
  });

  it('drops self-referencing pairs', () => {
    expect(validateCorrelationPairs([pair('a', 'a'), pair('a', 'b')], ['a', 'b'])).toEqual([pair('a', 'b')]);
  });

  it('drops duplicate pairs, including reversed A↔B duplicates', () => {
    const valid = validateCorrelationPairs(
      [pair('a', 'b', 'First description.'), pair('a', 'b', 'Duplicate.'), pair('b', 'a', 'Reversed duplicate.'), pair('b', 'c')],
      ['a', 'b', 'c'],
    );
    expect(valid).toEqual([pair('a', 'b', 'First description.'), pair('b', 'c')]);
  });
});

describe('findCorrelations', () => {
  it('returns an empty array without calling the LLM when fewer than two findings are accepted', async () => {
    const llm = new FakeLlm(() => {
      throw new Error('LLM must not be called');
    });
    expect(await findCorrelations([], llm)).toEqual([]);
    expect(await findCorrelations([accepted('a')], llm)).toEqual([]);
    expect(llm.calls).toHaveLength(0);
  });

  it('returns validated pairs from the model and filters invalid references, self-pairs, and duplicates', async () => {
    const evidence: EvidenceItem[] = [
      {
        id: 'e1',
        submission_id: 's1',
        source_type: 'bio',
        origin: 'user_supplied',
        original_value: 'bio text',
        source_reference: 'bio',
        label: 'bio',
        content: 'I build the Atlas Fleet Console at Northstar Robotics.',
        retrieval_status: 'submitted',
        retrieval_detail: null,
        retrieved_at: null,
      },
    ];
    const findings = [
      accepted('f1', 'The bio names the Atlas Fleet Console.', 'bio'),
      accepted('f2', 'A public README exposes the staging Argo CD endpoint.', 'github_readme:demo/atlas'),
      accepted('f3', 'The portfolio repeats the employer name.', 'portfolio_page:https://maya.example/'),
    ];

    const llm = new FakeLlm((request) => {
      expect(request.system).toContain('risk correlation analyst');
      expect(request.user).toContain('id: f1');
      expect(request.user).toContain('id: f2');
      expect(request.user).toContain('id: f3');
      expect(request.user).toContain('I build the Atlas Fleet Console');
      return JSON.stringify([
        pair('f1', 'f2', 'The bio names the internal platform whose staging endpoint the README exposes.'),
        pair('f2', 'f1', 'Reversed duplicate that must be dropped.'),
        pair('f1', 'f1', 'Self reference that must be dropped.'),
        pair('f1', 'ghost', 'Unknown reference that must be dropped.'),
        pair('f3', 'f2', 'The portfolio and README together identify the employer and its deployment host.'),
      ]);
    });

    const correlations = await findCorrelations(findings, llm, evidence);

    expect(llm.calls).toHaveLength(1);
    expect(correlations).toHaveLength(2);
    expect(correlations[0]).toMatchObject({
      finding_id_a: 'f1',
      finding_id_b: 'f2',
      combined_risk_description: 'The bio names the internal platform whose staging endpoint the README exposes.',
    });
    expect(correlations[1]).toMatchObject({ finding_id_a: 'f3', finding_id_b: 'f2' });
    expect(correlations.every((entry) => typeof entry.id === 'string' && entry.id.length > 0)).toBe(true);
    expect(new Set(correlations.map((entry) => entry.id)).size).toBe(2);
  });

  it('returns [] when the model finds no genuine pair', async () => {
    const llm = new FakeLlm(() => '[]');
    const result = await findCorrelations([accepted('a'), accepted('b')], llm);
    expect(result).toEqual([]);
    expect(llm.calls).toHaveLength(1);
  });

  it('retries a malformed response once and accepts a valid second response', async () => {
    let calls = 0;
    const llm = new FakeLlm(() => {
      calls += 1;
      if (calls === 1) return '{"finding_id_a":"a"}';
      return JSON.stringify([pair('a', 'b')]);
    });
    const result = await findCorrelations([accepted('a'), accepted('b')], llm);
    expect(calls).toBe(2);
    expect(result).toHaveLength(1);
  });

  it('rejects malformed output after two attempts', async () => {
    const llm = new FakeLlm(() => JSON.stringify([{ finding_id_a: 'a', finding_id_b: 'b' }]));
    await expect(findCorrelations([accepted('a'), accepted('b')], llm)).rejects.toThrow();
    expect(llm.calls).toHaveLength(2);
  });

  it('does not retry transport failures', async () => {
    const llm = new FakeLlm(() => {
      throw new Error('network down');
    });
    await expect(findCorrelations([accepted('a'), accepted('b')], llm)).rejects.toThrow('network down');
    expect(llm.calls).toHaveLength(1);
  });
});
