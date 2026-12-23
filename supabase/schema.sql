-- Obscura — Supabase / PostgreSQL schema
-- Four tables: submissions, findings, correlations, scores.
--
-- Security model:
--   * RLS is enabled on every table.
--   * There are NO anon/authenticated policies. All browser access goes through
--     Supabase Edge Functions, which use the server-only service-role key.
--   * The service-role key must never be shipped to the browser.
--   * Each submission stores only a SHA-256 hash of a one-time assessment access
--     token. The raw token is returned once to the submitting client, so a
--     submission UUID alone is never sufficient authorization.
--
-- Run this file in the Supabase SQL Editor (or wire it into your migration flow).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- submissions
-- ---------------------------------------------------------------------------
create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  linkedin_url text not null check (char_length(btrim(linkedin_url)) between 1 and 2048),
  github_username text not null check (char_length(btrim(github_username)) between 1 and 39),
  portfolio_url text check (portfolio_url is null or char_length(portfolio_url) between 1 and 2048),
  bio text check (bio is null or char_length(bio) <= 2000),
  access_token_hash text not null unique check (access_token_hash ~ '^[0-9a-f]{64}$'),
  evidence_items jsonb not null default '[]'::jsonb check (jsonb_typeof(evidence_items) = 'array'),
  analysis_meta jsonb not null default '{}'::jsonb check (jsonb_typeof(analysis_meta) = 'object')
);

comment on column public.submissions.access_token_hash is
  'SHA-256 hex digest of the one-time assessment capability token. Never stores the raw token.';
comment on column public.submissions.evidence_items is
  'Structured evidence catalog collected for this submission (user-supplied, retrieved public, and retrieval notices).';
comment on column public.submissions.analysis_meta is
  'Partial-failure disclosure, retrieval status, specialist status, and pipeline limitations.';

-- ---------------------------------------------------------------------------
-- findings
-- ---------------------------------------------------------------------------
create table if not exists public.findings (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions(id) on delete cascade,
  agent_category text not null check (agent_category in ('identity_osint', 'social_engineering', 'technical_infra')),
  claim text not null check (btrim(claim) <> ''),
  source_reference text,
  recommended_fix text,
  evidence_quality integer check (evidence_quality between 1 and 5),
  severity integer check (severity between 1 and 5),
  status text not null default 'raw' check (status in ('raw', 'accepted', 'rejected')),
  rejection_reason text,
  contribution_value numeric check (contribution_value is null or contribution_value >= 0),
  created_at timestamptz not null default now(),
  constraint findings_rejected_requires_reason check (
    status <> 'rejected' or (rejection_reason is not null and btrim(rejection_reason) <> '')
  ),
  constraint findings_accepted_requires_evidence check (
    status <> 'accepted' or (
      source_reference is not null
      and btrim(source_reference) <> ''
      and evidence_quality is not null
      and severity is not null
      and contribution_value is not null
    )
  ),
  constraint findings_only_accepted_scored check (
    status = 'accepted' or contribution_value is null
  )
);

create index if not exists findings_submission_id_idx on public.findings (submission_id);
create index if not exists findings_submission_status_idx on public.findings (submission_id, status);

-- ---------------------------------------------------------------------------
-- correlations
-- ---------------------------------------------------------------------------
create table if not exists public.correlations (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions(id) on delete cascade,
  finding_id_a uuid not null references public.findings(id) on delete cascade,
  finding_id_b uuid not null references public.findings(id) on delete cascade,
  combined_risk_description text not null check (btrim(combined_risk_description) <> ''),
  created_at timestamptz not null default now(),
  constraint correlations_distinct_findings check (finding_id_a <> finding_id_b)
);

create index if not exists correlations_submission_id_idx on public.correlations (submission_id);
-- Prevent the same unordered pair from being stored twice (A↔B or B↔A).
create unique index if not exists correlations_unique_unordered_pair_idx
  on public.correlations (submission_id, least(finding_id_a, finding_id_b), greatest(finding_id_a, finding_id_b));

-- ---------------------------------------------------------------------------
-- scores
-- ---------------------------------------------------------------------------
create table if not exists public.scores (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions(id) on delete cascade,
  total_score numeric not null check (total_score >= 0 and total_score <= 100),
  raw_count integer not null check (raw_count >= 0),
  accepted_count integer not null check (accepted_count >= 0),
  created_at timestamptz not null default now(),
  constraint scores_accepted_not_above_raw check (accepted_count <= raw_count),
  constraint scores_one_per_submission unique (submission_id)
);

create index if not exists scores_submission_id_idx on public.scores (submission_id);

-- ---------------------------------------------------------------------------
-- Row Level Security: deny-by-default for browser roles
-- ---------------------------------------------------------------------------
alter table public.submissions enable row level security;
alter table public.findings enable row level security;
alter table public.correlations enable row level security;
alter table public.scores enable row level security;

-- Remove Supabase's default public-schema grants from browser-facing roles.
-- With RLS enabled and no policies, anon/authenticated can neither read nor write.
revoke all on table public.submissions from public, anon, authenticated;
revoke all on table public.findings from public, anon, authenticated;
revoke all on table public.correlations from public, anon, authenticated;
revoke all on table public.scores from public, anon, authenticated;

-- The Edge Functions use the service-role client (bypasses RLS).
grant all on table public.submissions to service_role;
grant all on table public.findings to service_role;
grant all on table public.correlations to service_role;
grant all on table public.scores to service_role;
