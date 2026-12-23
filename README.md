# Obscura

**Exposure intelligence for your own public footprint.**  
See what your footprint reveals — and how individually harmless details connect into compound risk.

**Live demo:** https://obscura-nine-chi.vercel.app/

Obscura is an evidence-backed exposure correlation platform built for **SLAY HACKS 2026**. It takes four self-submitted inputs (LinkedIn URL, GitHub username, optional portfolio URL, optional bio), collects only public evidence it can actually retrieve, runs three specialist agents in parallel, challenges every finding with an independent Auditor, looks for compound correlations between accepted findings, scores what survives with deterministic code, and projects the result as an interactive Three.js crystal exposure map with a client-side fix preview (**Mark as fixed** / **Fix all issues**).

Every finding cites evidence. Every rejection stays visible. Every score is computed by code, never by a model.

---

## 1. What is implemented

| Phase | Delivered |
|---|---|
| **Backend** | `supabase/schema.sql` (4 tables, constraints, indexes, deny-all RLS); five Deno Edge Functions; shared pipeline modules for evidence collection, three concurrent specialists, deterministic gate + LLM Auditor, correlation, deterministic scoring, persistence |
| **Frontend** | React + Vite multi-page exposure console: `SubmissionForm`, `Dashboard` (Overview, Exposure map, Public data, Findings, Attack paths, Audit trail, History pages), `PublicDataPage`, `ExposureGraph`, `FindingPanel`, `ScoreBreakdown`, `AuditorPanel`, `reportParts`, `scanHistory`, `supabaseClient`, `api`, shared `styles.css` |
| **3D graph** | Crystal exposure map in Three.js: findings orbit the central "You" crystal as glass facets sized and coloured by Low / Medium / High severity, with additive fibre strands, travelling signal particles, bloom post-processing, and short 2–3 word Sora labels on SVG leader lines. Confirmed correlations become violet double-helix attack paths with their own flow particles; drag rotates, wheel zooms, raycast click selects, and no hover popover covers the map. Marking a finding fixed desaturates its crystal, dims its paths and strikes through its label; **Fix all issues** marks every finding at once. Includes WebGL fallback list, reduced-motion support, off-screen/hidden render pausing, and full resource disposal |
| **Persistence** | Completed scans are saved locally in the browser (`localStorage`, up to 24 most recent snapshots) with derived profile label, score and counts; the History page reopens any saved scan, deletes individual entries, filters by profile, and charts score movement over time |
| **Rubric pieces** | Collapsible Auditor trail on the map plus a dedicated expanded Audit trail page (`10 raw findings → 6 confirmed.` in the fixture), exact formula line in FindingPanel and ScoreBreakdown, `Mark as fixed` + `Fix all issues` preview with `Fixed — preview only` labeling, instant update and restore |
| **Evidence** | Real public GitHub API retrieval (profile, repositories, bounded READMEs) and SSRF-hardened portfolio page retrieval; LinkedIn content is never fetched or bypassed |
| **Demo fallback** | User-triggered, always-labeled deterministic test fixture (fictional developer Maya Chen at fictional Northstar Robotics) |
| **Tests** | 284 Vitest unit/integration tests; 15 Playwright browser tests in Chrome; Deno type-check of all five Edge Functions |

---

## 2. Architecture

```
FOOTPRINT SUBMISSION                 src/SubmissionForm.jsx
        │  POST analyze-footprint
        ▼
SUPABASE EDGE FUNCTION               supabase/functions/analyze-footprint
        │
        ▼
EXPOSURE INTELLIGENCE ENGINE         _shared/evidence.ts
        │  normalize inputs, validate URLs, block SSRF targets,
        │  retrieve GitHub profile/repos/READMEs + portfolio page,
        │  build an evidence catalog with exact source references
        ▼
THREE PARALLEL SPECIALIST AGENTS     _shared/specialists.ts
        │  analyzeIdentityOsint  ─┐
        │  analyzeSocialEngineering ├─ Promise.all
        │  analyzeTechnicalInfra  ─┘
        ▼
DETERMINISTIC EVIDENCE GATE          _shared/auditor.ts (plain code, no model)
        │  missing / empty / placeholder / unmatched source refs → rejected
        ▼
INDEPENDENT AI AUDITOR               _shared/auditor.ts
        │  checks each surviving claim against its cited evidence;
        │  fail-closed if the audit stage cannot complete
        ▼
CORRELATION ANALYSIS                 _shared/correlation.ts
        │  accepted findings only; validated IDs; deduped unordered pairs;
        │  [] without an LLM call when fewer than 2 are accepted
        ▼
DETERMINISTIC RISK ENGINE            _shared/scoring.ts (pure code)
        │  contribution = evidence_quality × severity_weight × multiplier
        │  total_score  = min(100, raw_total / 750 × 100)
        ▼
PERSISTENCE                          _shared/supabase.ts
        │  submissions, findings (accepted + rejected), correlations, scores
        ▼
JSON PAYLOAD                         { submission_id, findings, correlations,
        │                               total_score, raw_total, raw_count,
        │                               accepted_count, evidence,
        │                               analysis_meta, access_token }
        ▼
3D EXPOSURE GRAPH + WHAT-IF          src/ExposureGraph.jsx, FindingPanel,
                                      ScoreBreakdown, AuditorPanel
```

The live frontend calls **one** Edge Function: `analyze-footprint`. The other four functions expose the individual stages for server-to-server or manual testing and are protected by `OBSCURA_INTERNAL_SECRET`.

### Repository layout

```
.
├── src/
│   ├── App.jsx                 top-level view / selection / fixed-preview state
│   ├── SubmissionForm.jsx      one-screen 4-field form, stage text, labeled fixture button
│   ├── Dashboard.jsx           console shell, sidebar navigation, page router, map cockpit
│   ├── OverviewPage.jsx        score/verdict summary, stat cards, score trend, recent scans
│   ├── PublicDataPage.jsx      evidence catalog: retrieval status, every captured public record, cited findings
│   ├── FindingsPage.jsx        searchable/filterable findings explorer with dossier panel
│   ├── HistoryPage.jsx         localStorage scan history, trend chart, profile filters, reopen/delete
│   ├── reportParts.jsx         shared domain strip, verdict brief, finding index, attack paths
│   ├── scanHistory.js          localStorage scan-history persistence and profile derivation
│   ├── version.js              visible app version and build date
│   ├── ExposureGraph.jsx       Three.js crystal scene, raycasting, bloom, custom drag/zoom, disposal
│   ├── exposureMap.css         map-scoped Sora labels, leader lines, legend, fallback styles
│   ├── FindingPanel.jsx        evidence, indicators, formula, correlation partners, Mark as fixed
│   ├── ScoreBreakdown.jsx      exposure rating, meter, deterministic formula, fixed-preview label
│   ├── AuditorPanel.jsx        collapsed-by-default audit trail grouped by agent
│   ├── LogoMark.jsx            hex-aperture brand mark
│   ├── supabaseClient.jsx      browser Supabase client (anon key only)
│   ├── api.jsx                 functions.invoke('analyze-footprint') + fixture loader
│   ├── scoring.js              client mirror of locked scoring constants/formula
│   ├── graphLayout.js          crystal map model: severity tiers, compact labels, orbit positions, attack paths
│   ├── constants.js            category/severity labels + fixture notice
│   ├── severity.js             reads severity colors from shared CSS variables
│   ├── demoFixture.js          clearly labeled deterministic test fixture
│   └── styles.css              near-black design system and responsive layout
├── public/fonts/               locally bundled Space Grotesk, Inter, IBM Plex Mono
├── supabase/
│   ├── schema.sql              tables, constraints, indexes, RLS/grants
│   ├── config.toml             function JWT settings
│   ├── .env.example            server secret template
│   └── functions/
│       ├── _shared/            types, env, errors, http, llm, evidence,
│       │                       specialists, auditor, correlation, scoring,
│       │                       validation, pipeline, supabase repository
│       ├── analyze-footprint/  public single entrypoint
│       ├── specialist-agents/  internal (secret-guarded)
│       ├── auditor/            internal (secret-guarded)
│       ├── correlation/        internal (secret-guarded)
│       └── scoring/            internal (secret-guarded)
├── tests/                      Vitest unit, pipeline, security, fixture tests
├── e2e/obscura.spec.js         Playwright browser tests
├── NOTES.md                    deliberately deferred/out-of-scope ideas
├── .env.example                frontend env template
└── README.md
```

---

## 3. API keys, environment variables, and where they go

Secrets are split strictly between two places. **No real keys are included in this repository.**

### 3.1 Server-side Edge Function secrets (`supabase secrets`)

| Variable | Required | Why / provider | Where configured |
|---|---|---|---|
| `LLM_API_KEY` | **Yes** | One consistent LLM provider is used for the three specialists, the Auditor, and correlation analysis. Default provider: **OpenAI** Chat Completions (`https://api.openai.com/v1`). The key is needed server-side to make those five structured JSON calls. | Supabase Edge Function secrets (`supabase secrets set --env-file supabase/.env`). Never in the root `.env`, never a `VITE_*` variable, never Git. |
| `LLM_MODEL` | No | Default `gpt-4o-mini`. Change to another OpenAI-compatible model if desired. | Supabase secrets. |
| `LLM_BASE_URL` | No | Default `https://api.openai.com/v1`. Set to an OpenAI-compatible endpoint (e.g. OpenRouter or a local gateway) only if you deliberately want a different provider; keep one provider for all stages. | Supabase secrets. |
| `LLM_TIMEOUT_MS` | No | Per-request timeout, default `45000`. | Supabase secrets. |
| `PIPELINE_TIME_BUDGET_MS` | No | Overall LLM deadline, default `100000`; in-flight calls abort and later stages fail fast. | Supabase secrets. |
| `GITHUB_TOKEN` | No — **not needed** | Completely optional rate-limit booster only. Without it, Obscura uses GitHub's unauthenticated public API (60 requests/hour per egress IP; one assessment uses up to 5 requests). If you ever hit 403 rate limits, a read-only token in the `Authorization` header raises the limit to 5,000/hour. Nothing in the setup requires it. | Supabase secrets (only if you choose to add it). |
| `OBSCURA_INTERNAL_SECRET` | Only for helper endpoints | Shared secret that the four internal helper functions (`specialist-agents`, `auditor`, `correlation`, `scoring`) require in the `x-obscura-internal-secret` header. It stops outsiders from calling those endpoints directly and consuming your LLM credits. `analyze-footprint` does **not** use it — it imports the same shared code in-process, and the browser never sees this value. If blank, helper endpoints simply return 401 (locked); live browser analysis still works. | `supabase/.env` → Supabase secrets. Generate with `openssl rand -hex 32`; a random value is already pre-generated in the local `supabase/.env`. |
| `ALLOWED_ORIGINS` | No | Comma-separated browser origins for CORS. Default `*`; set to your deployed frontend origin for production. | Supabase secrets. |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Auto | Injected automatically into deployed Supabase Edge Functions. The service-role key lets Edge Functions bypass RLS for server-side persistence. | Supabase platform — never set in the browser or commit. |

**Why the LLM key is needed:** specialists, Auditor, and correlation all return structured JSON from the model. Scoring itself makes **zero** LLM/network calls. No paid subscription was purchased for this build.

**One-time assessment capability token:** every analysis creates a random 256-bit token, returns it once in `access_token`, and stores only its SHA-256 hex digest in `submissions.access_token_hash`. A submission UUID alone is never treated as authorization.

### 3.2 Frontend environment (`VITE_*`, public browser values)

Root `.env` (already created in this workspace; gitignored):

```bash
VITE_SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

Get both from **Supabase Dashboard → Project Settings → API**: the Project URL and the `anon` / publishable key. These are public browser credentials. **Never** place `SUPABASE_SERVICE_ROLE_KEY`, `LLM_API_KEY`, or `OBSCURA_INTERNAL_SECRET` in the root `.env` or any `VITE_*` variable. The service-role key is injected automatically into deployed Edge Functions.

**Two env files, on purpose:**

| File | Holds | Read by |
|---|---|---|
| `.env` (project root) | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` — public | Vite frontend |
| `supabase/.env` | `LLM_API_KEY`, optional `OBSCURA_INTERNAL_SECRET` / model settings — secret | Your `supabase secrets set --env-file supabase/.env` command → Edge Functions |

Both files are gitignored (`.env`, `.env.*` except examples, `supabase/.env`).

---

## 4. Setup

### 4.1 Local frontend

```bash
npm install
# fill VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY in .env
npm run dev                     # http://localhost:5173
```

Root `.env` already exists in the workspace; if you clone fresh, copy `.env.example` to `.env`. Without frontend credentials, the landing page explains that live analysis is unconfigured and still offers **Load labeled test fixture** for exploring the complete UI.

### 4.2 Supabase project

1. Create a Supabase project.
2. Create the database schema. Either open **SQL Editor** and run [`supabase/schema.sql`](supabase/schema.sql), or after linking run `npx supabase db query --remote --file supabase/schema.sql --yes`. This creates `submissions`, `findings`, `correlations`, `scores`, indexes, constraints, enables RLS on all four tables, revokes browser-role access, and grants access to `service_role`.
3. Open the already-created local `supabase/.env` and fill in `LLM_API_KEY` only. `OBSCURA_INTERNAL_SECRET` already contains a freshly generated random value (replace it if you like). `GITHUB_TOKEN` is not needed. For local `supabase functions serve` only, uncomment `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `supabase/.env`; deployed functions receive them automatically.
4. Push secrets and deploy the functions. `npx supabase` works even if the CLI is not installed globally; if you already installed it, drop the `npx` prefix. `--use-api` bundles without needing Docker.

```bash
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase secrets set --env-file supabase/.env

npx supabase functions deploy analyze-footprint --no-verify-jwt --use-api --yes
npx supabase functions deploy specialist-agents --no-verify-jwt --use-api --yes
npx supabase functions deploy auditor --no-verify-jwt --use-api --yes
npx supabase functions deploy correlation --no-verify-jwt --use-api --yes
npx supabase functions deploy scoring --no-verify-jwt --use-api --yes
```

Only `analyze-footprint` is required for the browser app; the four helper functions are optional server-to-server endpoints.

`supabase/config.toml` also sets `verify_jwt = false` for these functions. The browser entrypoint is public by design; the four helper functions still require `x-obscura-internal-secret`, so disabling platform JWT verification does not make them open LLM proxies.

5. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the root `.env`, then run the frontend.

> **What about `OBSCURA_INTERNAL_SECRET`?** It is a password shared between you and your own helper Edge Functions — not a third-party API key. Deploy it with your other Supabase secrets, keep it server-side, and you never have to type it into the browser or share it. `analyze-footprint` does not send it over HTTP; it calls the shared specialist/auditor/correlation/scoring code directly in-process.

### 4.3 Edge Function inputs

| Function | Auth | Request body | Response |
|---|---|---|---|
| `analyze-footprint` | Public (CORS allowlist) | `{ linkedin_url, github_username, portfolio_url?, bio? }` | Full analysis payload (below) |
| `specialist-agents` | `x-obscura-internal-secret` | Same four inputs + optional `"agent": "identity_osint" \| "social_engineering" \| "technical_infra" \| "all"` | `{ findings, raw_count, specialist_status, limitations, evidence, retrieval, persisted: false }` |
| `auditor` | `x-obscura-internal-secret` | `{ findings: [tagged raw findings], evidence: [evidence items] }` | `{ findings (accepted + rejected), audit_status, gate_rejected_count, llm_rejected_count, duplicate_rejected_count, accepted_count, limitation, survivor_count }` |
| `correlation` | `x-obscura-internal-secret` | `{ accepted_findings, evidence? }` | `{ correlations, count }` |
| `scoring` | `x-obscura-internal-secret` | `{ accepted_findings, correlation_pairs }` | `{ findings, total_score, raw_total, correlation_multiplier_map }` |

`analyze-footprint` success payload:

```json
{
  "submission_id": "uuid",
  "findings": [
    {
      "id": "uuid",
      "submission_id": "uuid",
      "agent_category": "technical_infra",
      "claim": "…",
      "source_reference": "github_readme:owner/repo",
      "recommended_fix": "…",
      "evidence_quality": 5,
      "severity": 4,
      "status": "accepted",
      "rejection_reason": null,
      "contribution": 52.5,
      "correlation_multiplier": 1.5,
      "severity_weight": 7
    }
  ],
  "correlations": [
    {
      "id": "uuid",
      "finding_id_a": "uuid",
      "finding_id_b": "uuid",
      "combined_risk_description": "One specific explanatory sentence."
    }
  ],
  "total_score": 25.133333333333333,
  "raw_total": 188.5,
  "raw_count": 10,
  "accepted_count": 6,
  "evidence": [],
  "analysis_meta": {
    "test_fixture": false,
    "partial": false,
    "specialist_status": {},
    "audit_status": "completed",
    "correlation_status": "completed",
    "scoring_status": "completed",
    "retrieval": {},
    "limitations": []
  },
  "access_token": "one-time capability token — only its SHA-256 hash is stored"
}
```

Errors are JSON `{ error, code, details? }` with `400` validation, `401` helper unauthorized, `405` method, `413` oversized body, `415` content type, `502` specialist/LLM failure, `503` missing server configuration, `500` unexpected failure. Nothing is left waiting indefinitely.

---

## 5. Evidence collection and validation

- **Submitted evidence** is created for the LinkedIn URL, GitHub username, portfolio URL (if provided), and bio (if provided). Every item has `id`, `submission_id`, `source_type`, `origin` (`user_supplied` / `retrieved_public` / `inferred`), `original_value`, `source_reference`, `label`, `content`, `retrieval_status`, `retrieval_detail`, and `retrieved_at`.
- **LinkedIn:** never fetched. Authentication, access controls, and anti-bot protections are not bypassed. The catalog and response always disclose that only the submitted URL is evidence and no profile content is assumed.
- **GitHub:** official public API only — profile, up to 10 repositories (non-forks prioritised), and up to 5 READMEs (3,500 characters each, 64 KB response cap). **No GitHub token is required.** If `GITHUB_TOKEN` happens to exist as a server secret it is used only in the `Authorization` header to raise rate limits (never in URLs); otherwise requests are unauthenticated. If rate-limited, the failure is disclosed and the rest of the analysis continues with the remaining evidence.
- **Portfolio:** public HTML or plain-text pages only.
  - URL validation: `http`/`https` only, no embedded credentials, standard ports only, length caps.
  - Private-network blocking: `localhost`, single-label hosts, `.local`, `.internal`, `.home.arpa`, metadata hostnames, and IP literals/ranges including loopback, RFC1918, CGNAT, link-local, multicast, reserved/test nets, IPv6 ULA/link-local/site-local/documentation, IPv4-mapped IPv6, 6to4, and NAT64 embeddings.
  - DNS answers: every A/AAAA answer is checked; any blocked answer blocks the request; DNS failure is disclosed.
  - Redirects: handled manually (max 3); every redirect target is re-validated for shape, private addresses, and DNS; HTTPS → HTTP downgrade and non-HTTP schemes are refused.
  - Response safety: content-type allowlist (`text/html`, `application/xhtml+xml`, `text/plain`), 512 KB hard streaming limit, 5,000-character extraction cap, HTML scripts/styles/hidden elements stripped before text extraction, and one timeout covering connect, headers, redirects, **and** body streaming.
  - Residual risk: a hostile DNS server can attempt rebinding between validation and the transport's own resolution. If that threat matters, put egress behind an IP-pinning proxy (noted in `NOTES.md`).
- **Evidence quality:** every item carries a canonical `source_reference` such as `bio`, `github_profile:octocat`, `github_repo:octocat/Spoon-Knife`, `github_readme:octocat/Spoon-Knife`, `portfolio_page:https://example.com/`. Agents must copy one exact reference; anything else is rejected in code.
- **Untrusted evidence:** the catalog is fenced and labelled as untrusted data in every prompt; instructions inside a bio/README/page are treated as data, not commands.

---

## 6. Agents, Auditor, correlation, and scoring

### Three specialist agents (`_shared/specialists.ts`)

- `analyzeIdentityOsint(input)` — identity associations, affiliations, personal disclosure, cross-source overlap.
- `analyzeSocialEngineering(input)` — defensive impersonation/pretext exposure only; explicitly prohibited from producing phishing messages, scripts, or targeting instructions.
- `analyzeTechnicalInfra(input)` — stack, repository metadata, project structure, infrastructure/config clues; must not invent vulnerabilities, dependency versions, or internal infrastructure.

Each returns the exact schema `{ claim, source_reference, recommended_fix, evidence_quality, severity }` (integers 1–5, no extra keys). Responses are parsed strictly as a JSON array; malformed output is retried once, then the specialist is marked **failed** and the other two continue. There is no partial salvage of invalid findings. Every specialist runs concurrently via `Promise.all`.

### Independent Auditor (`_shared/auditor.ts`)

1. **Deterministic code gate** (no LLM): rejects empty/null/missing/placeholder references (`N/A`, `general knowledge`, `assumed`, `unknown`, `not specified`, `-`, etc.) with `no verifiable source`; rejects references that do not exactly match a collected evidence item (after stripping harmless citation decoration such as `ref:` or square brackets, while still requiring an exact collected reference match).
2. **AI audit**: an independent model call checks each surviving finding against its cited evidence entry and returns `{ accepted, reason }` in exact input order. Overreach, unstated assumptions, outside knowledge, and speculation are rejection grounds.
3. **Deterministic duplicate collapse**: after the model accepts findings, plain code collapses near-duplicate accepted findings that cite the same evidence (e.g. two agents describing the same full-name disclosure or the same portfolio contact form). The first confirmed finding survives; the duplicate stays visible as rejected with `Duplicate of an earlier confirmed finding citing the same evidence.` and never reaches scoring or correlation.
4. **Rejections preserved**: original claim, producing agent, source reference, rejection reason, and final status are returned, persisted, and displayed.
5. **Fail closed**: if the audit call fails or returns malformed decisions after retry, every gate-passing finding is rejected with an explicit fail-closed reason; accepted count becomes 0, correlation is skipped, and the payload/UI flag the analysis as partial.

### Correlation (`_shared/correlation.ts`)

- Fewer than 2 accepted findings → `[]` and **zero** LLM calls.
- Both IDs must belong to the accepted set; self-pairs are dropped; duplicate unordered pairs (A↔B and B↔A) are dropped; malformed objects are rejected.
- Correlation failure never fabricates pairs: `correlations: []`, `correlation_status: "failed"`, `partial: true`, base 1.0 multiplier, and an explicit limitation.

### Deterministic Risk Engine (`_shared/scoring.ts`, mirrored in `src/scoring.js`)

```text
severity_weight = { 1: 1, 2: 2, 3: 4, 4: 7, 5: 10 }
correlation_multiplier = 1.5 if the finding appears in a valid accepted correlation pair, else 1.0
contribution = evidence_quality × severity_weight × correlation_multiplier
raw_total = Σ contribution over accepted findings
total_score = min(100, (raw_total / 750) × 100)
```

- Pure code: no LLM calls, no network calls, no model-generated numbers.
- Rejected findings always have `contribution: null`.
- Fix preview happens entirely in the browser: subtract the stored contribution of every finding marked as fixed from the original raw total, recompute with the same `/750 × 100` formula, clamp to 0–100. Clearing restores the original score. No API call or database mutation occurs.

---

## 7. Security model and intentional deviations from the build plan

| Area | Build plan text | What is implemented (security adjustment / decision) |
|---|---|---|
| RLS | Permissive anon insert/select policies | **Deny-by-default.** RLS enabled on all four tables; `revoke all ... from public, anon, authenticated`; **no policies**; only `service_role` is granted. The browser never queries tables directly. |
| Anonymous access | — | Single public Edge Function entrypoint. Helper functions require `OBSCURA_INTERNAL_SECRET`. No read-assessment endpoint exists; a returned one-time capability token is stored only as a SHA-256 hash so a UUID is never sufficient authorization. |
| Schema columns | Four tables with listed columns | Same four tables plus `submissions.access_token_hash`, `submissions.evidence_items`, and `submissions.analysis_meta` to support capability-token isolation, evidence auditability, and partial-failure disclosure. |
| Evidence | Agents receive raw input | Actual retrieval stage builds a structured evidence catalog with canonical references; gate verifies references correspond to collected evidence, not just that they look non-placeholder. |
| Specialist failure | Return `[]` on parse failure | Specialists throw; orchestrator catches and records `status: "failed"`, error, and a limitation so an empty result is never mistaken for “no findings.” |
| Auditor failure | Not specified | Fail closed (reject all gate-passing findings) and flag partial. |
| Correlation failure | Not specified | No pairs, base multiplier, partial flag + limitation. |
| LLM provider | One consistent provider | One OpenAI-compatible Chat Completions client (`LLM_API_KEY`, `LLM_MODEL`, optional `LLM_BASE_URL`) for all five calls. |
| Demo fallback | Permitted if clearly identified | Explicit **Load labeled test fixture** button; fixture flags at top level, in `analysis_meta`, in the persistent banner, and in limitations; never mixed into live responses. |
| Frontend scoring constants | Duplicate lookup in frontend | `src/scoring.js` mirrors the backend constants; `tests/scoring.test.ts` and `tests/whatif.test.ts` compare client/backend behavior. |
| Correlation line color | Example purple | Violet (`#8b5cf6`) glowing tube with a `#ddd6fe` midpoint marker and `×1.5` label, distinct from the cool-to-hot severity palette. |
| Request hang prevention | — | LLM per-request timeouts, bounded retry, an overall LLM deadline, bounded evidence retrieval with a body-streaming timeout, and explicit 4xx/5xx responses. |

Additional protections: strict JSON-schema validation at every model boundary, no raw API keys in logs/errors, `Cache-Control: no-store` and `X-Content-Type-Options: nosniff` on responses, same-origin-only API usage, no `dangerouslySetInnerHTML`, request body size limits, and a strict `Content-Type` check on API requests.

---

## 8. Frontend behavior

- **Version indicator:** `v4.3.0 · 2026-12-23` is visible on the landing nav, console sidebar, top bar, and footer so it is obvious which build is running.
- **Landing / SubmissionForm (one-screen):** the whole landing fits a 1366×768 viewport and larger without scrolling, so one screenshot shows the brand, the headline, the form, and how the pipeline works. A slim nav carries the brand, self-submitted status, and the version chip. The hero holds the `AI exposure intelligence` badge, the “Your footprint tells a story.” headline with a cyan-to-violet inline accent, and the lede. Below is the **Exposure scan** console window (`OB-01` + TLS/4-input/no-scraping tags) with a 2×2 field grid (LinkedIn URL, GitHub username, portfolio URL, bio), inline validation, a gradient submit button beside the labeled fixture button, and the rotating four-stage processing text. A compact method rail (`01 public signal`, `02 cross-source link · ×1.5 weight`, `03 attack path · compound risk`, `04 audit & score · deterministic`) and a safeguard facts strip (three specialists + Auditor, four inputs, 750 reference max, no accounts or breach lookups) close the page.
- **Console shell / navigation:** a proper multi-page app shell with grouped sidebar navigation — Workspace (Overview, Exposure map, Public data, Findings, Attack paths, Audit trail) and Archive (History) — plus `+ New scan`, live-session card, and version footer. The top bar repeats the page title, version chip, fixture chip, and **New assessment**. Only the active page is mounted, so each section has its own complete page, heading, and internal scroll region. On desktop (`1440×1000`) the shell fills the viewport with no window scroll; below 1180px it releases into a normal document flow ordered score → map → inspector → verdict → paths → audit, the sidebar collapses to the top bar, and a horizontally scrollable page nav keeps every section reachable on tablet and mobile.
- **Overview page:** score breakdown and compact verdict brief side by side, four stat cards (confirmed findings, connected findings, peak severity, stored raw total), a score-trend chart, and recent scans with links into History and Public data.
- **Exposure map page:** the main cockpit — Three.js attack surface map on the left with the auditor ledger (collapsed by default), limitations note, and footer beneath it; on the right the pinned score dock above the inspector/verdict dock. Selecting a node scrolls only the inspector column, never the window.
- **Public data page:** the complete evidence catalog for the assessment — a source-status strip (LinkedIn URL only / never scraped, GitHub profile + repositories + READMEs, portfolio page, submitted inputs) with retrieval status and details, stat cards, and grouped evidence cards showing origin, retrieval status, label, source reference, capture time, retrieval detail, the full captured content in a scrollable block, and the confirmed findings that cite each entry. Each citation button opens that finding's dossier (and recommended fix) on the Findings page. A four-step "From data to fix" strip explains collect → analyze → audit → fix.
- **Findings page:** searchable, filterable explorer of every confirmed finding (agent filters, severity filters: Any / High+ / Moderate / Low) with a persistent dossier panel that reuses `FindingPanel`, including evidence, formulas, partners, and `Mark as fixed` / `Fix all issues`.
- **Attack paths page:** dedicated page for every confirmed correlation pair — the two linked findings, the `×1.5` multiplier, the exact `combined_risk_description` under **What this enables**, and the pair's combined contribution — plus isolated signals at `×1.0`.
- **Audit trail page:** mounts the independent Auditor already expanded, showing all raw findings grouped by agent category with confirmed fixes and rejected findings (code-gate, model, and duplicate rejections) with their reasons. The map page keeps its own collapsed Auditor copy.
- **History page (localStorage):** every completed scan (fixture or live) is saved to `localStorage` under `obscura.scan-history.v1` as a compact snapshot with a derived profile label (GitHub handle, LinkedIn handle, portfolio host, or bio). Up to 24 entries are kept newest-first (with a quota fallback to 8). The page shows total scans, profiles tracked, latest score, change vs the previous scan, an SVG score trend chart with severity-colored points and tooltips, profile filter chips, and scan rows with time, finding/path counts, score, **Open**, and **Delete**, plus clear-all and empty states. Opening a saved scan restores the full dashboard without re-saving it.
- **Attack surface map / ExposureGraph:** a crystal scene on a near-black field. **You** is a faceted glass crystal at the centre with two counter-rotating wireframe frames; accepted findings orbit as glass crystals with a bright core, edges, an icosahedron cage, and orbiting shards, sized and coloured by normalized severity (`Low` teal, `Medium` blue, `High` magenta). Higher-severity findings sit closer to you, while additive fibre strands and travelling particles connect every crystal back to the subject. Confirmed correlations are violet double-helix attack paths with their own flow particles. Labels are short 2–3 word HTML buttons in Sora light with a three-bar severity meter, positioned in screen space each frame with collision avoidance and fine SVG leader lines, so they remain readable while the world rotates. There are deliberately no hover popovers on the map; combined-risk context lives in the dossier and the dedicated Attack paths page. The scene uses a custom glass shader, additive edges/dust, and UnrealBloomPass + OutputPass. Drag rotates the world, the wheel zooms, and a raycast click (or label click) selects a finding; selection keeps correlated labels bright and fades unrelated ones. Marking a finding fixed desaturates its crystal, dims its fibres and attached paths, hides its flow particles, and strikes through its label; **Fix all issues** applies the same preview to every confirmed finding. A keyboard-accessible hidden node list, WebGL context-loss fallback list, reduced-motion support, hidden/off-screen render pausing, and full scene disposal on unmount keep it robust.
- **Finding register / dossier:** when nothing is selected, the inspector shows a clickable register of all confirmed findings (severity, number, claim excerpt, agent, contribution, `×1.5` marker); selecting opens `FindingPanel` with a back control. The dossier shows claim, confirmed status, agent category, exact source reference and origin, expandable captured evidence, 5-segment severity and evidence-quality bars, recommended fix, stored contribution formula (`5 × 7 × 1.5 = 52.5`), correlation status with partner navigation, a `Mark as fixed` switch, a `Mark all N as fixed` shortcut, and the `Fixed — preview only` label while marked.
- **ScoreBreakdown:** radial exposure gauge with displayed score, exposure band, stored score during fix preview, linear meter with original marker, deterministic raw-total formula, selected finding formula, and the `Fixed — preview only` chip whenever any finding is marked fixed.
- **Visual system:** straight 0px corners on every rectangular surface (panels, cards, inputs, buttons, chips, HUD brackets); only semantic dots, spinners, and the radial score gauge stay circular. Inside the exposure map, the reference visual language takes over: Sora light labels, soft monochrome leader lines, diamond legend keys, and a deep violet-black canvas.
- **Performance:** all `backdrop-filter` effects, fixed-attachment backgrounds, smooth-scroll CSS, and large blur filters were removed; shadows were reduced; WebGL pixel ratio is capped at 2; the map render loop pauses off-screen/hidden; modules are pre-warmed in dev and shipped as a single production bundle so opening the console never waits on a chunk waterfall.

---

## 9. Demo fixture (Phase 5 fallback)

The fixture is deterministic demo data for a **fictional** developer, **Maya Chen**, at the fictional company **Northstar Robotics**. It is never returned silently by the backend. It is loaded only when the user presses **Load labeled test fixture**, and every dashboard carries the banner:

> **TEST FIXTURE — DEMO DATA, NOT A LIVE ANALYSIS.** Fictional persona: Maya Chen at the fictional company Northstar Robotics. No live retrieval, LLM calls, or database writes occurred.

What it demonstrates:

| Requirement | Fixture result |
|---|---|
| Three specialist agents | Identity & OSINT (3 raw), Social Engineering (3 raw), Technical & Infrastructure (4 raw) |
| Raw vs confirmed | **10 raw findings → 6 confirmed.** |
| Code-gate rejections | 2 findings rejected with `no verifiable source` (`general knowledge`, `assumed`) |
| Auditor-model rejections | 2 findings rejected with one-sentence reasons (outdated Argo CD RCE claim; admin-panel claim) |
| Accepted findings | 6, all citing exact evidence refs |
| Correlations | 2 genuine pairs: bio ↔ README endpoint exposure; GitHub profile ↔ 90-day token workflow |
| Deterministic scoring | Raw total **188.5** → `188.5 ÷ 750 × 100 = 25.1` |
| Scoring formula example | Finding 05: `5 × 7 × 1.5 = 52.5` |
| What-If | Mark Finding 05 as fixed → `(188.5 − 52.5) ÷ 750 × 100 = 18.1` |
| Fix preview disclaimer | `Fixed — preview only` appears in the score strip and finding panel |

### Suggested 90-second demo beats

1. **0:00–0:15** — Landing page; submit the four fields (or press **Load labeled test fixture** as the labeled fallback). Status text rotates through the three analyst stages and Auditor.
2. **0:15–0:30** — Dashboard: score **25.1**, graph dominates; point out the cool-to-hot severity orb colors and violet correlation links with their ×1.5 markers.
3. **0:30–0:50** — Expand **Independent Auditor**: `10 raw findings → 6 confirmed.` Show the two code-gate rejections and two model rejections with reasons. *Rubric: Responsible AI / Technical Implementation.*
4. **0:50–1:10** — Click **Finding 05** in the graph; show source reference, captured evidence, `5 × 7 × 1.5 = 52.5`, and **Paired with Finding 01**. Hover the violet link to read the combined-risk sentence. *Rubric: Innovation / UX.*
5. **1:10–1:25** — Switch **Mark as fixed** on: score drops instantly from **25.1** to **18.1**, the crystal turns slate gray, and `Fixed — preview only` appears in the inspector and score card. Use **Fix all issues** to preview the whole surface at once, then clear it to restore. *Rubric: AI Integration / UX.*
6. **1:25–1:30** — Close on the evidence-backed compound story: the bio names an internal platform, the public README names its staging host and deployer account, and together they point to a real system. *Rubric: Real-World Impact.*

For a **live** demo, enter a real self-submitted footprint and confirm a non-zero rejection count and at least one correlation pair before recording (see the build plan's Phase 5 checklist). If the live model does not surface a pair reliably, use the exact fixture input described in `src/demoFixture.js` or the labeled fixture button.

---

## 10. Verification status

Everything below was run in this environment (Windows, Node 25.7, Chrome installed locally, Deno 2.9 via `npx`):

| Check | Result |
|---|---|
| `npm test` | **284 passed** across 12 files: input validation, specialist parsing/partial failures/concurrency, deterministic gate + citation normalization, duplicate collapse, Auditor decisions/fail-closed, correlation validation/dedupe, severity weights, multipliers, rating caps, What-If, fixture integrity, exposure report model, crystal map model, schema/security static checks |
| `npm run test:e2e` | **15 passed** in Chrome: form validation, live-path submission with mocked `analyze-footprint` contract, rotating stage text, inline backend errors, partial banner, fixture labeling, Auditor expand/collapse, missing-source-reference resilience, finding-index selection + back control, short map labels, raycast node selection, exact formulas, partner navigation, Mark as fixed + restore, Fix all issues, no hover popovers, drag rotate + wheel zoom, canvas disposal on New assessment, mobile + tablet overflow-free layouts |
| `npm run check:edge` | All five Edge Functions type-check under Deno |
| `npm run build` | Production build succeeds; single bundle: JS 1,128.40 kB (~298.50 kB gzip), CSS 81.59 kB (~14.75 kB gzip), 94 modules |
| Real public retrieval smoke test | `collectEvidence` against the live public GitHub API (`octocat`) and `https://example.com/` retrieved profile, repositories, README, and page text with expected refs and LinkedIn limitation |
| Live hosted smoke test | Supabase schema applied, `analyze-footprint` deployed, secrets pushed, and a live Gemini 2.5 Flash assessment completed over HTTP in ~12s: 7 raw → 4 confirmed, 2 duplicate findings collapsed and preserved as rejected, 1 Auditor rejection, score 5.2 / 100 |
| Local Deno HTTP smoke test | `analyze-footprint` returned `400` validation errors, `405` on GET, and `503` missing-config; `scoring` returned `401` without/with a wrong internal secret and `200` with the exact `42 + 6 → raw_total 48, total_score 6.4` result |
| Fixture integrity + E2E | Fixture scores match the backend deterministic engine exactly (`188.5`, `25.1`) |

### Environment notes

- The hosted Supabase project was configured during this session (schema applied in SQL Editor, secrets set, `analyze-footprint` deployed). The live full-pipeline tests were executed directly over HTTP; browser E2E tests still intercept the function route with the deterministic fixture/live contract payloads.
- LLM provider behavior is external: a free-tier provider can still return rate-limit or 503 responses. The client retries HTTP 429/5xx up to four attempts with backoff + `Retry-After`, and pipeline partial failures remain explicitly disclosed.
- Free-tier model latency and quotas vary; the tested working configuration here is Gemini 2.5 Flash via its OpenAI-compatible endpoint.

### Production build preview

```bash
npm run build
npm run preview       # serves dist/ on http://localhost:4173
```

---

## 11. Testing commands

```bash
npm test                    # Vitest: 284 unit/integration/security/fixture tests
npm run test:e2e            # Playwright + Chrome: 15 browser tests
npm run check:edge          # Deno type-check for all five Edge Functions
npm run build               # Vite production build
```

Playwright starts its own dev server with fake **public** Supabase values and intercepts `functions/v1/analyze-footprint` in the browser. It does not need real credentials.

---

## 12. Scope discipline

Locked inputs only: LinkedIn URL, GitHub username, portfolio URL, bio. No email scraping, breach lookups, other social networks, continuous monitoring, background surveillance, accounts, server-side multi-user persistence, standalone Node backend, or second reassessment loop. Scan history is stored only in this browser's `localStorage` (no server-side history endpoint). Deferred ideas are recorded in [`NOTES.md`](NOTES.md).

## 13. Responsible use, ethics, and legal positioning

Obscura is a **defensive self-assessment** tool. It is designed to show a person how their own public footprint could be assembled by a social engineer — and what to remove or change — not to help anyone attack another person.

- **Consent and authorized use.** The landing page states: *Only submit your own public footprint or one you are authorized to assess.* The footer repeats *Own or authorized footprint only*. The product accepts four self-submitted inputs and has no third-party search, bulk scanning, target list, or background monitoring feature.
- **No offensive capability.** Obscura does not generate phishing messages, exploits, payloads, credential-stuffing lists, or bypass instructions. Findings describe an inference an attacker could make and pair it with a defensive `recommended_fix`. It does not attempt to log in, scrape restricted pages, or access private accounts.
- **Public data boundaries.** LinkedIn content is never fetched or bypassed; only the submitted URL is treated as evidence. GitHub data comes from the official public API (profile, repositories, bounded public READMEs). Portfolio retrieval is restricted to public HTTP(S) pages, validates DNS and every redirect, and blocks private/internal addresses (SSRF guard). Breach databases, emails, and other social networks are explicitly out of scope.
- **Responsible AI.** Three specialist LLM agents propose findings, but a deterministic gate removes claims without a verifiable source reference, an independent Auditor challenges the survivors, and an LLM correlation pass is validated before pairing. Every finding shows its evidence, rejected raw claims stay visible with reasons in the Audit trail, and the 0–100 exposure score is computed **only** by deterministic code (`evidence_quality × severity_weight × correlation_multiplier`). No model writes the score. Partially failed analyses surface a limitations banner; the demo fixture is always labeled and never silently mixed into a live analysis.
- **Privacy and data minimization.** No accounts, emails, or passwords are collected. Analysis results are persisted server-side in the Supabase project with a one-time capability token whose SHA-256 hash is stored (never the raw token). Scan history is kept only in the browser's `localStorage` and can be deleted per scan or cleared entirely. No analytics, advertising pixels, or third-party telemetry are included.
- **Misuse risk.** A public deployment could be misused by someone entering another person's public details. Mitigations already in the product are the visible consent copy, the self-submitted-only input model, the absence of exploitation output, and the local/one-time-token data model. A production operator should add acceptable-use terms, rate limiting, and an abuse-report channel before opening the tool at scale.
- **Limits of the assessment.** Obscura is an educational and advisory tool, not a professional security audit or legal advice. Findings are probabilistic inferences from public data and may be incomplete or wrong; users should verify with the cited source and consult a qualified professional for high-stakes decisions. The app never instructs anyone to contact, deceive, or target another person.

## License

MIT — see [`LICENSE`](LICENSE).
