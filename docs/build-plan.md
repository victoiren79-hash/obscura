# Obscura — Full Build Plan (file-by-file, for your agent)

## Build order (so a "thin but polished" build stays thin)

**Phase 1 — Backend first, fully working, tested with fake data before any UI exists.** Schema, then all five Edge Functions, verified with a manual test submission via curl or Supabase's function test console.

**Phase 2 — Frontend skeleton against real backend output.** SubmissionForm, App.jsx wiring, Dashboard shell — get real data flowing to the screen before touching Three.js.

**Phase 3 — The graph.** ExposureGraph.jsx is the single highest-value file in this project — it's what a judge remembers. Build it after everything else works, so you're styling and animating against real findings, not guessing at data shape.

**Phase 4 — The four rubric-proof UI pieces.** AuditorPanel, ScoreBreakdown, the correlation line styling, the What-If simulation label. These are what turn "the pipeline works" into "the judge can verify it in 90 seconds."

**Phase 5 — Seed one guaranteed correlation pair into your test data** before recording the demo. Don't rely on the live LLM to find a compound risk on the first take — have a known-working example ready as a fallback script if the live run doesn't surface one.

Do not add a fourth data source, a persistence/accounts layer, or the reassessment loop at any phase. If an idea for "one more thing" comes up mid-build, it goes in a notes file, not into Phase 1–5.

---

## Phase 1 — Database

**schema.sql**
Create four tables in Supabase Postgres.

`submissions`: id (uuid, primary key, default gen_random_uuid()), created_at (timestamptz, default now()), linkedin_url (text, not null), github_username (text, not null), portfolio_url (text, nullable), bio (text, nullable).

`findings`: id (uuid, primary key, default gen_random_uuid()), submission_id (uuid, foreign key references submissions(id), not null), agent_category (text, not null, check constraint restricting values to 'identity_osint', 'social_engineering', 'technical_infra'), claim (text, not null), source_reference (text, nullable), recommended_fix (text, nullable), evidence_quality (integer, check constraint between 1 and 5), severity (integer, check constraint between 1 and 5), status (text, not null, default 'raw', check constraint restricting values to 'raw', 'accepted', 'rejected'), rejection_reason (text, nullable), contribution_value (numeric, nullable), created_at (timestamptz, default now()).

`correlations`: id (uuid, primary key, default gen_random_uuid()), submission_id (uuid, foreign key references submissions(id), not null), finding_id_a (uuid, foreign key references findings(id), not null), finding_id_b (uuid, foreign key references findings(id), not null), combined_risk_description (text, not null), created_at (timestamptz, default now()).

`scores`: id (uuid, primary key, default gen_random_uuid()), submission_id (uuid, foreign key references submissions(id), not null), total_score (numeric, not null), raw_count (integer, not null), accepted_count (integer, not null), created_at (timestamptz, default now()).

Add an index on findings(submission_id) and an index on correlations(submission_id). Enable row-level security on all four tables with a permissive policy allowing anon insert and select, since there's no auth layer in this build — every submission is anonymous and self-contained.

---

## Phase 1 — Backend: Supabase Edge Functions

**specialist-agents**
Exports three functions, each taking `{ linkedin_url, github_username, portfolio_url, bio }` and calling the LLM API independently, returning a strict JSON array of findings. Every finding object must have exactly this shape: `{ claim: string, source_reference: string, recommended_fix: string, evidence_quality: integer 1-5, severity: integer 1-5 }`. Instruct the model explicitly in every prompt: if it cannot point to a specific piece of submitted data for a claim, omit that claim entirely rather than invent a source_reference.

`analyzeIdentityOsint(input)` — system prompt: "You are an OSINT exposure analyst. You are given a user's own submitted LinkedIn URL, GitHub username, portfolio URL, and bio — nothing else. Identify what an attacker could learn about this person's identity, routines, affiliations, or personal details purely from what is visible in this submitted data. For every finding, you must precisely describe the specific piece of submitted data it came from in source_reference. If you cannot point to a specific piece of submitted data, do not report the finding. Respond with a JSON array of findings only, no prose, no markdown code fences."

`analyzeSocialEngineering(input)` — system prompt: "You are a social engineering risk analyst. You are given a user's own submitted LinkedIn URL, GitHub username, portfolio URL, and bio. Identify specific pretexting or phishing angles an attacker could construct using only this submitted data — for example, impersonating a colleague named in the bio, or referencing a specific project visible in the GitHub profile. For every finding, cite the exact piece of submitted data in source_reference. Do not invent details not present in the submission. Respond with a JSON array of findings only, no prose, no markdown code fences."

`analyzeTechnicalInfra(input)` — system prompt: "You are a technical exposure analyst. You are given a user's own submitted GitHub username and portfolio URL. Identify technical exposure visible from this data alone — exposed tech stack choices, naming conventions suggesting internal tools, outdated dependencies visible in public repos, or infrastructure clues in the portfolio. For every finding, cite the exact repo, file, or page the claim is drawn from in source_reference. Do not speculate beyond what is directly visible. Respond with a JSON array of findings only, no prose, no markdown code fences."

Each function must wrap the LLM call in a try/catch, parse the response as JSON, and on parse failure return an empty array rather than throwing — a single agent's failure must not take down the whole analysis.

**auditor**
Exports one function, `auditFindings(rawFindings)`, taking the combined array from all three specialist agents (each finding tagged with which agent produced it).

Step one, in plain code, before any LLM call: iterate every finding and reject outright — status 'rejected', rejection_reason "no verifiable source" — any finding whose source_reference is empty, null, or matches a placeholder pattern (case-insensitive match against strings like "n/a", "general knowledge", "assumed", "unknown", "not specified"). This gate must run in code and must never depend on a model call.

Step two: for findings that pass the gate, call the LLM with this system prompt: "You are an evidence auditor. You will review a list of security findings, each with a claim and a source_reference. For each finding, determine whether the claim is actually and reasonably supported by what the source_reference describes, or whether it overreaches, assumes unstated facts, or presents speculation as fact. Accept only findings that are directly and reasonably supported by their cited source. Respond with a JSON array matching the input order exactly, where each object is { accepted: boolean, reason: string (one sentence) }. No prose, no markdown code fences."

Merge the code-gate rejections and the LLM's accept/reject decisions into one final list, each finding carrying its final status ('accepted' or 'rejected') and reason. Return this full list — rejected findings are not discarded, they're returned and stored, since the Auditor panel needs to display them.

**correlation**
Exports one function, `findCorrelations(acceptedFindings)`, taking only findings with status 'accepted'.

If fewer than 2 accepted findings, return an empty array immediately without calling the LLM.

Otherwise call the LLM with this system prompt: "You are a risk correlation analyst. You are given a list of accepted, evidence-backed findings about one person's digital exposure, each with an id. Identify pairs of findings that, combined, create a risk more serious than either finding alone — for example, a job title revealing an internal tool name combined with a public repo showing that tool's authentication pattern. Only report a pair if both findings are in the provided list and the combination is concrete and specific, not vague or speculative. Respond with a JSON array where each object is { finding_id_a: string, finding_id_b: string, combined_risk_description: string (one sentence) }. No prose, no markdown code fences. If no genuine pair exists, respond with an empty array."

After the LLM responds, validate in code that both finding_id_a and finding_id_b exist in the accepted set passed in — discard any pair referencing an id not in that set before returning.

**scoring**
Exports one function, `computeScores(acceptedFindings, correlationPairs)`. Pure function, no LLM call, no network request.

Define a fixed severity weight lookup as a plain object: `{ 1: 1, 2: 2, 3: 4, 4: 7, 5: 10 }`.

Build a set of finding ids that appear in any correlation pair. For each accepted finding: `correlation_multiplier = 1.5` if its id is in that set, else `1.0`. Compute `contribution = evidence_quality * severityWeight[severity] * correlation_multiplier`. Attach this contribution value to the finding object.

Sum all contributions into `raw_total`. Define `reference_maximum = 750` (derived from 10 findings at max possible per-finding contribution of 5 × 10 × 1.5). Compute `total_score = Math.min(100, (raw_total / reference_maximum) * 100)`.

Return `{ findings: [...with contribution attached], total_score, correlation_multiplier_map }`.

**analyze-footprint**
The single entrypoint the frontend calls. Receives `{ linkedin_url, github_username, portfolio_url, bio }` via POST.

Sequence: validate linkedin_url and github_username are present (reject with a 400 and clear message if missing — portfolio_url and bio are optional). Insert a row into submissions, capturing the returned id. Call `analyzeIdentityOsint`, `analyzeSocialEngineering`, and `analyzeTechnicalInfra` concurrently using `Promise.all`, tagging each returned finding with its agent_category before merging into one array. Pass the merged array to `auditFindings`. Filter the result to accepted findings only, pass those to `findCorrelations`. Pass accepted findings and correlation pairs to `computeScores`. Insert every finding (both accepted and rejected, with their final status and contribution where applicable) into the findings table, insert every validated correlation pair into the correlations table, insert one row into scores with the total_score, raw_count (total findings across all three agents before auditing), and accepted_count.

Return one JSON payload to the frontend: `{ submission_id, findings: [...], correlations: [...], total_score, raw_count, accepted_count }`. Wrap the entire sequence in a try/catch; on any failure, return a 500 with a plain error message — never a silent failure that leaves the frontend waiting indefinitely.

---

## Phase 2 — Frontend: wiring

**supabaseClient.jsx**
Initialize and export a single Supabase client instance, reading the project URL and anon key from environment variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).

**api.jsx**
Export one function, `analyzeFootprint(formData)`, which POSTs formData to the `analyze-footprint` edge function via the Supabase client's `functions.invoke`, awaits the response, and returns the parsed payload. On error, throw a new Error with a readable message extracted from the response rather than the raw error object, so the UI can display something meaningful.

**App.jsx**
Root component. Holds top-level state: `view` ('submission' or 'dashboard'), `analysisResult` (null until a submission succeeds), `selectedFindingId` (null initially), `simulatedFindingIds` (a Set, empty initially, tracking which nodes have "Simulate fix" checked).

Renders SubmissionForm when view is 'submission', passing a callback that sets analysisResult and switches view to 'dashboard' on success. Renders Dashboard when view is 'dashboard', passing analysisResult, selectedFindingId, a setter for it, simulatedFindingIds, and a toggle function for adding/removing a finding id from that set. Sets document.title to "Obscura" on mount.

**SubmissionForm.jsx**
Four fields: LinkedIn URL (required, text input, type="url"), GitHub username (required, text input), portfolio URL (optional, text input, type="url"), bio (optional, textarea). Local state for form values and a `submitting` boolean.

On submit: set submitting true, call `analyzeFootprint` from api.jsx. While submitting is true, replace the button label with a rotating sequence of status strings shown one at a time on a timer — "Analyzing identity signals…", "Analyzing social engineering risk…", "Analyzing technical exposure…", "Auditing findings…" — cycling every 1.5 seconds purely for visual pacing, independent of when the real response arrives. On success, call the parent's success callback with the result and clear submitting. On failure, set submitting false and display the thrown error's message in a visible inline error element above the form, not an alert.

Page title "Obscura" and the tagline "See what your footprint reveals" above the form.

---

## Phase 3 — The graph

**Dashboard.jsx**
Receives analysisResult, selectedFindingId, onSelectFinding, simulatedFindingIds, onToggleSimulate as props.

Computes the displayed total score: starts from `analysisResult.total_score`, then subtracts the `contribution` of every finding whose id is in simulatedFindingIds, clamped to a minimum of 0.

Layout: ScoreBreakdown at the top receiving the displayed total score, the raw total score, whether any simulation is active, and (if a finding is selected) that finding's data. Below that, ExposureGraph as the main element, receiving all accepted findings, correlations, selectedFindingId, onSelectFinding, and simulatedFindingIds. Beside or below the graph, FindingPanel rendered only when selectedFindingId is set, receiving the matching finding object, whether it's currently in simulatedFindingIds, and onToggleSimulate. Below everything, AuditorPanel receiving the full findings list (accepted and rejected) and the raw_count/accepted_count.

**ExposureGraph.jsx**
Three.js scene, instantiated in a useEffect on mount, cleaned up on unmount. One central sphere representing the user, positioned at the origin. One node per accepted finding, arranged in a circle or loose sphere around the center, each connected to the center by a thin line.

Color each finding-node using a severity-to-color mapping: severity 1 → green, 2 → yellow-green, 3 → yellow, 4 → orange, 5 → red. When a finding's id is in simulatedFindingIds, override its color to a desaturated gray regardless of severity, signaling it as mitigated.

For every correlation pair, draw an additional line directly between the two finding-nodes it references, styled distinctly from the center-to-node lines — thicker width and a distinct color (e.g. purple) — so correlated pairs are visually identifiable without clicking. Attach the correlation's combined_risk_description as data on that line object, displayed in a small tooltip/label on hover (raycasting on pointer move to detect hover over graph objects).

Clicking a finding-node (raycasting on click) calls onSelectFinding with that finding's id. The currently selected node should render with a visible highlight (e.g. a ring or outline) distinct from severity coloring.

Use OrbitControls for camera rotation/zoom so the graph is explorable, not static.

**FindingPanel.jsx**
Displays the selected finding's claim, source_reference, a labeled evidence_quality and severity (rendered as short filled-bar indicators, not raw numbers alone), recommended_fix, and the finding's contribution value.

Below that, a checkbox labeled "Simulate fix" bound to whether this finding's id is in simulatedFindingIds, calling onToggleSimulate(finding.id) on change. When checked, display the text "Simulated — not yet verified" directly beneath the checkbox for as long as it stays checked.

---

## Phase 4 — Rubric-proof pieces

**ScoreBreakdown.jsx**
Shows the current displayed total score in large text at the top. If any simulation is active (simulatedFindingIds non-empty, passed down as a boolean), show "Simulated — not yet verified" next to the score. Below the score, if a finding is selected, show the literal breakdown line using that finding's real stored values: `{evidence_quality} × {severity_weight} × {correlation_multiplier} = {contribution}` — compute severity_weight and correlation_multiplier client-side from the same fixed lookup table used in the backend scoring function (duplicate the small lookup object here rather than importing cross-runtime) so the displayed math always matches the finding's actual severity and correlation status.

**AuditorPanel.jsx**
Collapsible, collapsed by default (local useState boolean, toggled by clicking the header). Header text: "{raw_count} raw findings → {accepted_count} confirmed." Expanded view groups all findings (accepted and rejected) by agent_category under three subheadings, each finding shown with its claim, status, and — for rejected findings — the rejection_reason displayed in place of a fix recommendation.

**styles.css**
One shared stylesheet. Dark theme: background near-black (#0a0a0a or similar), body text light gray/white, severity colors as CSS custom properties (--severity-low, --severity-mid, --severity-high) reused by both the graph's color logic (read via getComputedStyle if needed) and any non-Three.js severity indicators in FindingPanel/AuditorPanel, so the color language is consistent across the 2D UI and the 3D graph. No component-specific layout logic lives here beyond structural CSS — interaction logic (hover handlers, click handlers, timers) stays inline in each component file.

---

## Demo checklist (Phase 5)

Before recording: submit a test profile and confirm at least one correlation pair actually appears — if the live LLM run doesn't surface one reliably, prepare a specific known-input combination (exact LinkedIn bio wording + exact GitHub repo description) that you've tested produces one, and use that exact input in the recorded take. Confirm the Auditor panel shows a real non-zero rejection count before recording — if your test data is too clean and nothing gets rejected, add one deliberately vague/unsupported-sounding detail to the bio field so the Auditor has something genuine to reject on camera. Confirm the What-If toggle's score change and "Simulated" label are both visible in the same frame when toggled.

Submission text template: name the exact video timestamp for the Auditor rejection count, the correlation example, the visible scoring formula, and the simulation label — one sentence per rubric category, each pointing at a specific moment in the video rather than a general claim.