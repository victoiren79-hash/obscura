import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigurationError } from '../supabase/functions/_shared/errors.ts';
import {
  LlmError,
  LlmFormatError,
  callJsonArray,
  createLlmClient,
  extractJsonArray,
  withDeadline,
} from '../supabase/functions/_shared/llm.ts';
import type { LlmClient } from '../supabase/functions/_shared/llm.ts';
import { FakeLlm } from './helpers/mocks.ts';

const API_KEY = 'sk-test-secret-key-do-not-leak-123456';

function chatResponse(content: string): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { content } }] }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('OpenAI-compatible LLM client', () => {
  it('refuses to initialize without LLM_API_KEY', () => {
    vi.stubEnv('LLM_API_KEY', '');
    expect(() => createLlmClient()).toThrow(ConfigurationError);
    expect(() => createLlmClient({ apiKey: '' })).toThrow(/LLM_API_KEY is not configured/);
  });

  it('sends a server-side Chat Completions request and returns message content', async () => {
    const fetchSpy = vi.fn(async () => chatResponse('[{"ok":true}]'));
    const llm = createLlmClient({
      apiKey: API_KEY,
      baseUrl: 'https://llm.example.test/v1/',
      model: 'test-model',
      timeoutMs: 5_000,
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });

    const result = await llm.complete({
      system: 'System rules.',
      user: 'User evidence.',
      maxTokens: 321,
    });

    expect(result).toBe('[{"ok":true}]');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://llm.example.test/v1/chat/completions');
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${API_KEY}`);
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({
      model: 'test-model',
      temperature: 0,
      max_tokens: 321,
      stream: false,
      messages: [
        { role: 'system', content: 'System rules.' },
        { role: 'user', content: 'User evidence.' },
      ],
    });
  });

  it('accepts array-form content parts from compatible providers', async () => {
    const fetchSpy = vi.fn(async () =>
      new Response(
        JSON.stringify({ choices: [{ message: { content: [{ type: 'text', text: '[]' }] } }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    const llm = createLlmClient({ apiKey: API_KEY, fetchImpl: fetchSpy as unknown as typeof fetch });
    expect(await llm.complete({ system: 's', user: 'u' })).toBe('[]');
  });

  it('retries a 5xx response once, then succeeds', async () => {
    let calls = 0;
    const fetchSpy = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ error: { message: 'upstream overloaded' } }), {
          status: 503,
          headers: { 'content-type': 'application/json' },
        });
      }
      return chatResponse('[]');
    });
    const llm = createLlmClient({
      apiKey: API_KEY,
      fetchImpl: fetchSpy as unknown as typeof fetch,
      retryDelaysMs: [1, 1, 1],
    });
    expect(await llm.complete({ system: 's', user: 'u' })).toBe('[]');
    expect(calls).toBe(2);
  });

  it('keeps retrying overloaded 503 responses with backoff and succeeds on a later attempt', async () => {
    let calls = 0;
    const fetchSpy = vi.fn(async () => {
      calls += 1;
      if (calls < 4) {
        return new Response(JSON.stringify({ error: { message: 'high demand' } }), {
          status: 503,
          headers: { 'content-type': 'application/json' },
        });
      }
      return chatResponse('[]');
    });
    const llm = createLlmClient({
      apiKey: API_KEY,
      fetchImpl: fetchSpy as unknown as typeof fetch,
      retryDelaysMs: [1, 1, 1],
    });
    expect(await llm.complete({ system: 's', user: 'u' })).toBe('[]');
    expect(calls).toBe(4);
  });

  it('gives up after four overloaded 503 attempts', async () => {
    const fetchSpy = vi.fn(async () =>
      new Response(JSON.stringify({ error: { message: 'high demand' } }), {
        status: 503,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const llm = createLlmClient({
      apiKey: API_KEY,
      fetchImpl: fetchSpy as unknown as typeof fetch,
      retryDelaysMs: [1, 1, 1],
    });
    await expect(llm.complete({ system: 's', user: 'u' })).rejects.toThrow(/HTTP 503/);
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });

  it('does not retry auth failures and never includes the API key in the error', async () => {
    const fetchSpy = vi.fn(async () =>
      new Response(JSON.stringify({ error: { message: `bad key ${API_KEY}` } }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const llm = createLlmClient({ apiKey: API_KEY, fetchImpl: fetchSpy as unknown as typeof fetch });
    let caught: unknown;
    try {
      await llm.complete({ system: 's', user: 'u' });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(LlmError);
    expect((caught as LlmError).code).toBe('llm_auth_error');
    expect((caught as Error).message).not.toContain(API_KEY);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('does not retry a 400 response', async () => {
    const fetchSpy = vi.fn(async () =>
      new Response(JSON.stringify({ error: { message: 'bad model' } }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const llm = createLlmClient({ apiKey: API_KEY, fetchImpl: fetchSpy as unknown as typeof fetch });
    await expect(llm.complete({ system: 's', user: 'u' })).rejects.toThrow(/HTTP 400/);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('times out hung requests, retries once, then reports a timeout', async () => {
    const fetchSpy = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          });
        }),
    );
    const llm = createLlmClient({
      apiKey: API_KEY,
      timeoutMs: 15,
      fetchImpl: fetchSpy as unknown as typeof fetch,
      retryDelaysMs: [1],
    });
    await expect(llm.complete({ system: 's', user: 'u' })).rejects.toThrow(/timed out/);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('rejects non-JSON envelopes and empty content', async () => {
    const nonJson = vi.fn(async () => new Response('<html>gateway</html>', { status: 200 }));
    const llmNonJson = createLlmClient({ apiKey: API_KEY, fetchImpl: nonJson as unknown as typeof fetch });
    await expect(llmNonJson.complete({ system: 's', user: 'u' })).rejects.toThrow(/non-JSON response envelope/);

    const empty = vi.fn(async () => chatResponse(''));
    const llmEmpty = createLlmClient({
      apiKey: API_KEY,
      fetchImpl: empty as unknown as typeof fetch,
      retryDelaysMs: [1],
    });
    await expect(llmEmpty.complete({ system: 's', user: 'u' })).rejects.toThrow(/empty response/);
    expect(empty).toHaveBeenCalledTimes(2);
  });
});

describe('strict JSON array extraction', () => {
  it('accepts a JSON array and a single markdown fence around it', () => {
    expect(extractJsonArray('[]')).toEqual([]);
    expect(extractJsonArray('  [1, 2]  ')).toEqual([1, 2]);
    expect(extractJsonArray('```json\n[{"a":1}]\n```')).toEqual([{ a: 1 }]);
    expect(extractJsonArray('```\n[]\n```')).toEqual([]);
  });

  it.each([
    ['empty string', ''],
    ['prose', 'Here is the array: []'],
    ['object instead of array', '{"findings": []}'],
    ['single-quoted pseudo-JSON', "[{'a': 1}]"],
    ['broken JSON', '[{"a": 1,]'],
    ['fence plus trailing prose', '```json\n[]\n```\nDone.'],
  ])('rejects %s', (_label, text) => {
    expect(() => extractJsonArray(text)).toThrow(LlmFormatError);
  });
});

describe('callJsonArray', () => {
  const request = { system: 's', user: 'u' };

  it('retries malformed output once and returns the validated second sample', async () => {
    const llm = new FakeLlm((_request, callNumber) =>
      callNumber === 1 ? 'not json' : JSON.stringify([{ accepted: true }]),
    );
    const result = await callJsonArray(llm, request, (items) => items as Array<{ accepted: boolean }>);
    expect(result).toEqual([{ accepted: true }]);
    expect(llm.calls).toHaveLength(2);
  });

  it('rejects after two malformed samples', async () => {
    const llm = new FakeLlm(() => '{"not":"an array"}');
    await expect(callJsonArray(llm, request, (items) => items)).rejects.toThrow(LlmFormatError);
    expect(llm.calls).toHaveLength(2);
  });

  it('retries when schema validation rejects the array', async () => {
    const llm = new FakeLlm((_request, callNumber) =>
      callNumber === 1 ? '[{"bad":true}]' : '[{"good":true}]',
    );
    const result = await callJsonArray(llm, request, (items) => {
      const first = items[0] as Record<string, unknown>;
      if (!('good' in first)) throw new LlmFormatError('bad shape');
      return items;
    });
    expect(result).toEqual([{ good: true }]);
    expect(llm.calls).toHaveLength(2);
  });

  it('does not re-sample transport errors', async () => {
    const llm = new FakeLlm(() => {
      throw new Error('connection reset');
    });
    await expect(callJsonArray(llm, request, (items) => items)).rejects.toThrow('connection reset');
    expect(llm.calls).toHaveLength(1);
  });
});

describe('overall deadline wrapper', () => {
  it('aborts long calls and fails fast once the budget is exhausted', async () => {
    const slow: LlmClient = {
      complete: async (request) => {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, 200);
          request.signal?.addEventListener('abort', () => {
            clearTimeout(timer);
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          });
        });
        return '[]';
      },
    };
    const deadline = Date.now() + 25;
    const limited = withDeadline(slow, deadline, Date.now);
    await expect(limited.complete({ system: 's', user: 'u' })).rejects.toMatchObject({
      code: 'llm_budget_exceeded',
    });
    // Once past the deadline, no call is started at all.
    const after = withDeadline(slow, Date.now() - 1, Date.now);
    await expect(after.complete({ system: 's', user: 'u' })).rejects.toMatchObject({
      code: 'llm_budget_exceeded',
    });
  });
});
