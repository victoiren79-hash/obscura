import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (relativePath: string) => readFileSync(join(root, relativePath), 'utf8');

const SCHEMA = read('supabase/schema.sql');
const TABLE_NAMES = ['submissions', 'findings', 'correlations', 'scores'];

function listFiles(dir: string, extensions: string[] = ['.js', '.jsx', '.css', '.html']): string[] {
  const full = join(root, dir);
  if (!existsSync(full)) return [];
  const results: string[] = [];
  for (const entry of readdirSync(full, { withFileTypes: true })) {
    const relative = `${dir}/${entry.name}`;
    if (entry.isDirectory()) results.push(...listFiles(relative, extensions));
    else if (extensions.some((extension) => entry.name.endsWith(extension))) results.push(relative);
  }
  return results;
}

describe('database schema security and integrity', () => {
  it('creates exactly the four required tables with UUID primary keys and timestamps', () => {
    const tables = Array.from(SCHEMA.matchAll(/create table if not exists public\.(\w+)/gi)).map((m) => m[1]);
    expect(tables.sort()).toEqual([...TABLE_NAMES].sort());
    for (const table of TABLE_NAMES) {
      const block = SCHEMA.split(`create table if not exists public.${table}`)[1].split(');')[0];
      expect(block).toContain('id uuid primary key default gen_random_uuid()');
      expect(block).toContain('created_at timestamptz not null default now()');
    }
  });

  it('enables RLS and removes public/anon/authenticated access on every table', () => {
    for (const table of TABLE_NAMES) {
      expect(SCHEMA).toMatch(new RegExp(`alter table public\\.${table} enable row level security`, 'i'));
      expect(SCHEMA).toMatch(new RegExp(`revoke all on table public\\.${table} from public, anon, authenticated`, 'i'));
      expect(SCHEMA).toMatch(new RegExp(`grant all on table public\\.${table} to service_role`, 'i'));
    }
  });

  it('has no permissive anonymous policies (browser roles cannot read or write directly)', () => {
    expect(SCHEMA).not.toMatch(/create policy/i);
    expect(SCHEMA).not.toMatch(/\bto anon\b/i);
    expect(SCHEMA).not.toMatch(/\bto authenticated\b/i);
    expect(SCHEMA).not.toMatch(/for select/i);
    expect(SCHEMA).not.toMatch(/using\s*\(\s*true\s*\)/i);
  });

  it('stores only a SHA-256 capability-token hash, never a raw token', () => {
    const submissionsBlock = SCHEMA.split('create table if not exists public.submissions')[1].split(');')[0];
    expect(submissionsBlock).toContain('access_token_hash text not null unique');
    expect(submissionsBlock).toContain("access_token_hash ~ '^[0-9a-f]{64}$'");
    expect(submissionsBlock).not.toMatch(/\baccess_token\s+text/);
    expect(submissionsBlock).toContain('evidence_items jsonb');
    expect(submissionsBlock).toContain('analysis_meta jsonb');
  });

  it('enforces finding category, score range, status, and rejection/contribution consistency', () => {
    const findingsBlock = SCHEMA.split('create table if not exists public.findings')[1].split(');')[0];
    expect(findingsBlock).toContain("agent_category in ('identity_osint', 'social_engineering', 'technical_infra')");
    expect(findingsBlock).toContain('evidence_quality integer check (evidence_quality between 1 and 5)');
    expect(findingsBlock).toContain('severity integer check (severity between 1 and 5)');
    expect(findingsBlock).toContain("status in ('raw', 'accepted', 'rejected')");
    expect(findingsBlock).toContain('findings_rejected_requires_reason');
    expect(findingsBlock).toContain('findings_accepted_requires_evidence');
    expect(findingsBlock).toContain('findings_only_accepted_scored');
    expect(findingsBlock).toContain('contribution_value numeric');
  });

  it('prevents self-correlation and duplicate unordered pairs, and adds the required indexes', () => {
    const correlationsBlock = SCHEMA.split('create table if not exists public.correlations')[1].split(');')[0];
    expect(correlationsBlock).toContain('finding_id_a <> finding_id_b');
    expect(correlationsBlock).toContain('references public.findings(id)');
    expect(SCHEMA).toContain('correlations_unique_unordered_pair_idx');
    expect(SCHEMA).toContain('least(finding_id_a, finding_id_b)');
    expect(SCHEMA).toContain('greatest(finding_id_a, finding_id_b)');
    expect(SCHEMA).toMatch(/create index if not exists findings_submission_id_idx on public\.findings \(submission_id\)/);
    expect(SCHEMA).toMatch(/create index if not exists correlations_submission_id_idx on public\.correlations \(submission_id\)/);
    expect(SCHEMA).toContain('scores_accepted_not_above_raw');
    expect(SCHEMA).toContain('scores_one_per_submission unique (submission_id)');
    expect(SCHEMA).toMatch(/total_score numeric not null check \(total_score >= 0 and total_score <= 100\)/);
  });
});

describe('backend secret and endpoint boundaries', () => {
  it('requires the internal secret on every helper Edge Function', () => {
    for (const name of ['specialist-agents', 'auditor', 'correlation', 'scoring']) {
      const source = read(`supabase/functions/${name}/index.ts`);
      expect(source).toContain('requireInternalRequest');
      expect(source).toMatch(/const unauthorized = requireInternalRequest\(req\);/);
      expect(source).toContain('if (unauthorized) return unauthorized;');
    }
  });

  it('fails closed when OBSCURA_INTERNAL_SECRET is not configured and uses constant-time comparison', () => {
    const http = read('supabase/functions/_shared/http.ts');
    expect(http).toContain("const configured = getEnv('OBSCURA_INTERNAL_SECRET');");
    expect(http).toContain('if (!configured || !provided) return false;');
    expect(http).toContain('timingSafeEqualStrings');
    expect(http).toContain('x-obscura-internal-secret');
  });

  it('uses the service-role client only in server-side shared code', () => {
    const supabaseModule = read('supabase/functions/_shared/supabase.ts');
    expect(supabaseModule).toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(supabaseModule).toContain('createServiceClient');
    const backendFiles = [
      ...listFiles('supabase/functions', ['.ts']),
    ];
    // Only supabase.ts should read the service-role key directly.
    const directKeyUsers = backendFiles.filter((file) => read(file).includes('SUPABASE_SERVICE_ROLE_KEY'));
    expect(directKeyUsers).toEqual(['supabase/functions/_shared/supabase.ts']);
    const frontendFiles = listFiles('src');
    expect(frontendFiles.filter((file) => read(file).includes('SERVICE_ROLE'))).toEqual([]);
  });

  it('keeps LLM_API_KEY server-side, read only by the Edge Function environment helper/client', () => {
    const frontendFiles = listFiles('src');
    for (const file of frontendFiles) {
      const source = read(file);
      expect(source).not.toContain('LLM_API_KEY');
      expect(source).not.toMatch(/sk-[A-Za-z0-9]{16,}/);
    }
    const backendFiles = listFiles('supabase/functions', ['.ts']);
    const llmKeyUsers = backendFiles.filter((file) => read(file).includes('LLM_API_KEY'));
    expect(llmKeyUsers.sort()).toEqual(
      ['supabase/functions/_shared/llm.ts', 'supabase/functions/_shared/env.ts'].sort().filter((file) => file !== 'supabase/functions/_shared/env.ts'),
    );
  });

  it('uses the server-only service helper only from Edge Function entrypoints', () => {
    const importers = listFiles('supabase/functions', ['.ts']).filter((file) =>
      read(file).includes("./_shared/supabase.ts") || read(file).includes("../_shared/supabase.ts"),
    );
    expect(importers).toEqual(['supabase/functions/analyze-footprint/index.ts']);
  });

  it('exposes only analyze-footprint to the browser and never hardcodes secrets', () => {
    const api = read('src/api.jsx');
    const invoked = Array.from(api.matchAll(/functions\.invoke\(\s*['"]([^'"]+)['"]/g)).map((m) => m[1]);
    expect(invoked).toEqual(['analyze-footprint']);
    expect(api).not.toContain('specialist-agents');
    expect(api).not.toContain('x-obscura-internal-secret');
    expect(read('src/supabaseClient.jsx')).toContain('VITE_SUPABASE_URL');
    expect(read('src/supabaseClient.jsx')).toContain('VITE_SUPABASE_ANON_KEY');
    expect(read('src/supabaseClient.jsx')).not.toContain('SERVICE_ROLE');
  });

  it('never uses raw HTML injection in the React frontend', () => {
    for (const file of listFiles('src')) {
      const source = read(file);
      expect(source).not.toContain('dangerouslySetInnerHTML');
      expect(source).not.toContain('innerHTML');
      expect(source).not.toContain('eval(');
    }
  });

  it('configures all five functions with JWT verification disabled and relies on the internal guard for helpers', () => {
    const config = read('supabase/config.toml');
    for (const name of ['analyze-footprint', 'specialist-agents', 'auditor', 'correlation', 'scoring']) {
      expect(config).toMatch(new RegExp(`\\[functions\\.${name}\\]\\s*\\nverify_jwt = false`));
      expect(existsSync(join(root, `supabase/functions/${name}/index.ts`))).toBe(true);
    }
  });

  it('does not include a standalone Node backend framework', () => {
    const pkg = JSON.parse(read('package.json'));
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    for (const forbidden of ['express', 'fastify', 'koa', 'hono', 'nestjs', '@nestjs/core', 'next']) {
      expect(deps[forbidden]).toBeUndefined();
    }
    expect(pkg.scripts).not.toHaveProperty('start:server');
    expect(existsSync(join(root, 'server'))).toBe(false);
  });

  it('gitignores local env files and ships only empty placeholder secrets', () => {
    const gitignore = read('.gitignore');
    expect(gitignore).toMatch(/^\.env$/m);
    expect(gitignore).toMatch(/^\.env\.\*$/m);
    expect(gitignore).toMatch(/^supabase\/\.env$/m);
    expect(gitignore).toMatch(/^!\.env\.example$/m);

    const serverEnvExample = read('supabase/.env.example');
    expect(serverEnvExample).toMatch(/^LLM_API_KEY=\s*$/m);
    expect(serverEnvExample).toMatch(/^OBSCURA_INTERNAL_SECRET=\s*$/m);
    expect(serverEnvExample).not.toMatch(/sk-[A-Za-z0-9]{16,}/);

    const frontendEnvExample = read('.env.example');
    expect(frontendEnvExample).toContain('VITE_SUPABASE_URL=');
    expect(frontendEnvExample).toContain('VITE_SUPABASE_ANON_KEY=');
    expect(frontendEnvExample).not.toMatch(/SERVICE_ROLE/);
    expect(frontendEnvExample).not.toMatch(/LLM_API_KEY/);
  });

  it('never logs raw secret values from the LLM client', () => {
    const llm = read('supabase/functions/_shared/llm.ts');
    expect(llm).not.toMatch(/console\.(log|error|warn)\([^)]*apiKey/);
    expect(llm).not.toMatch(/console\.(log|error|warn)\([^)]*Authorization/);
    expect(llm).toContain('Authorization: `Bearer ${apiKey}`');
  });
});

describe('required project files and component responsibilities', () => {
  it('contains every required frontend file', () => {
    for (const file of [
      'supabaseClient.jsx',
      'api.jsx',
      'App.jsx',
      'SubmissionForm.jsx',
      'Dashboard.jsx',
      'ExposureGraph.jsx',
      'FindingPanel.jsx',
      'ScoreBreakdown.jsx',
      'AuditorPanel.jsx',
      'styles.css',
    ]) {
      expect(existsSync(join(root, 'src', file))).toBe(true);
    }
  });

  it('keeps the four-field form locked and includes the exact required labels', () => {
    const form = read('src/SubmissionForm.jsx');
    expect(form.match(/<input\b/g)?.length).toBe(3);
    expect(form.match(/<textarea\b/g)?.length).toBe(1);
    expect(form).toContain('LinkedIn URL');
    expect(form).toContain('GitHub username');
    expect(form).toContain('Portfolio URL');
    expect(form).toContain('>Bio<');
    expect(form).toContain('See what your footprint reveals.');
    expect(form).toContain('Analyzing identity signals…');
    expect(form).toContain('Analyzing social engineering risk…');
    expect(form).toContain('Analyzing technical exposure…');
    expect(form).toContain('Auditing findings…');
    expect(form).not.toMatch(/email/i);
  });

  it('uses the fixed-preview wording in both the score strip and finding panel', () => {
    expect(read('src/ScoreBreakdown.jsx')).toContain('Fixed — preview only');
    expect(read('src/FindingPanel.jsx')).toContain('Fixed — preview only');
    expect(read('src/FindingPanel.jsx')).toContain('Mark as fixed');
    expect(read('src/Dashboard.jsx')).toContain('Fix all issues');
    expect(read('src/Dashboard.jsx')).toContain('Clear all fixed');
  });

  it('renders the Auditor header in the required format and is collapsed by default', () => {
    const auditor = read('src/AuditorPanel.jsx');
    expect(auditor).toContain('useState(false)');
    expect(auditor).toContain('{rawCount} raw findings → {acceptedCount} confirmed.');
    expect(auditor).toContain('rejection_reason');
    expect(auditor).toContain('AGENT_CATEGORIES.map');
  });

  it('implements the Three.js crystal map with raycasting, attack paths, and disposal', () => {
    const graph = read('src/ExposureGraph.jsx');
    const layout = read('src/graphLayout.js');
    expect(graph).toContain("from 'three'");
    expect(graph).toContain('EffectComposer');
    expect(graph).toContain('UnrealBloomPass');
    expect(graph).toContain('Raycaster');
    expect(graph).toContain('intersectObjects');
    expect(graph).toContain('buildExposureMapModel');
    expect(graph).toContain("box.addEventListener('pointerup', onPointerUp)");
    expect(graph).toContain("box.addEventListener('pointermove', onPointerMove)");
    expect(graph).toContain('setPointerCapture');
    expect(graph).not.toContain('graph-tooltip');
    expect(layout).toContain('combined_risk_description');
    expect(graph).toContain('geometry.dispose()');
    expect(graph).toContain('material.dispose()');
    expect(graph).toContain('renderer.dispose()');
    expect(graph).toContain('cancelAnimationFrame');
    expect(graph).toContain('ResizeObserver');
    expect(graph).toContain('prefers-reduced-motion');
  });

  it('never hardcodes findings into the map; it renders the findings prop', () => {
    const graph = read('src/ExposureGraph.jsx');
    const layout = read('src/graphLayout.js');
    expect(graph).toContain('buildExposureMapModel(findings, correlations)');
    expect(graph).not.toContain('Atlas Fleet Console');
    expect(graph).not.toContain('Northstar Robotics');
    expect(layout).not.toContain('Atlas Fleet Console');
    expect(layout).not.toContain('Northstar Robotics');
  });

  it('names the required specialist, auditor, correlation, and scoring exports', () => {
    const specialists = read('supabase/functions/_shared/specialists.ts');
    expect(specialists).toContain('export async function analyzeIdentityOsint');
    expect(specialists).toContain('export async function analyzeSocialEngineering');
    expect(specialists).toContain('export async function analyzeTechnicalInfra');
    expect(read('supabase/functions/_shared/auditor.ts')).toContain('export async function auditFindings');
    expect(read('supabase/functions/_shared/correlation.ts')).toContain('export async function findCorrelations');
    expect(read('supabase/functions/_shared/scoring.ts')).toContain('export function computeScores');
  });
});
