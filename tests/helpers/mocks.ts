import type { LlmClient, LlmRequest } from '../../supabase/functions/_shared/llm.ts';
import type {
  AssessmentRepository,
  CreateSubmissionData,
  PersistAssessmentData,
} from '../../supabase/functions/_shared/pipeline.ts';

export type RoleKey = 'osint' | 'social' | 'technical' | 'auditor' | 'correlation' | 'unknown';
export type RoleHandler = (request: LlmRequest, attempt: number) => string | Promise<string>;

export function detectRole(system: string): RoleKey {
  if (system.includes('OSINT exposure analyst')) return 'osint';
  if (system.includes('social engineering risk analyst')) return 'social';
  if (system.includes('technical exposure analyst')) return 'technical';
  if (system.includes('evidence auditor')) return 'auditor';
  if (system.includes('risk correlation analyst')) return 'correlation';
  return 'unknown';
}

export class FakeLlm implements LlmClient {
  calls: LlmRequest[] = [];
  active = 0;
  maxActive = 0;

  private readonly handler: (request: LlmRequest, callNumber: number, calls: LlmRequest[]) => string | Promise<string>;
  private readonly delayMs: number;

  constructor(
    handler: (request: LlmRequest, callNumber: number, calls: LlmRequest[]) => string | Promise<string>,
    options: { delayMs?: number } = {},
  ) {
    this.handler = handler;
    this.delayMs = options.delayMs ?? 0;
  }

  async complete(request: LlmRequest): Promise<string> {
    this.calls.push(request);
    const callNumber = this.calls.length;
    this.active += 1;
    this.maxActive = Math.max(this.maxActive, this.active);
    try {
      if (this.delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.delayMs));
      }
      return await this.handler(request, callNumber, this.calls);
    } finally {
      this.active -= 1;
    }
  }
}

export function createRoleLlm(
  handlers: Partial<Record<RoleKey, RoleHandler>>,
  options: { delayMs?: number } = {},
): FakeLlm {
  const attempts: Record<string, number> = {};
  return new FakeLlm(async (request) => {
    const role = detectRole(request.system);
    attempts[role] = (attempts[role] ?? 0) + 1;
    const handler = handlers[role];
    if (!handler) throw new Error(`No fake LLM handler configured for role "${role}".`);
    return handler(request, attempts[role]);
  }, options);
}

export function sequentialIds(prefix = 'id'): () => string {
  let counter = 0;
  return () => {
    counter += 1;
    return `${prefix}-${String(counter).padStart(4, '0')}`;
  };
}

export class InMemoryRepository implements AssessmentRepository {
  submissions = new Map<string, CreateSubmissionData>();
  persisted: PersistAssessmentData[] = [];
  failed: Array<{ submissionId: string; patch: { evidence_items: unknown[]; analysis_meta: Record<string, unknown> } }> = [];
  createCalls = 0;
  persistCalls = 0;

  async createSubmission(data: CreateSubmissionData): Promise<void> {
    this.createCalls += 1;
    this.submissions.set(data.id, { ...data });
  }

  async persistAssessment(data: PersistAssessmentData): Promise<void> {
    this.persistCalls += 1;
    this.persisted.push(structuredClone(data));
  }

  async markSubmissionFailed(
    submissionId: string,
    patch: { evidence_items: unknown[]; analysis_meta: Record<string, unknown> },
  ): Promise<void> {
    this.failed.push({ submissionId, patch: structuredClone(patch) });
  }
}

export function extractFindingIdsFromCorrelationPrompt(user: string): string[] {
  return Array.from(user.matchAll(/^id: (\S+)$/gm)).map((match) => match[1]);
}
