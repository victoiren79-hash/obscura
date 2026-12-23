## Obscura — Full Project Description

### Concept
Obscura is an AI exposure-intelligence platform that builds a digital twin of a user's own public footprint, shows how individually harmless pieces of information connect into real attack paths, and proves the connection with cited evidence rather than LLM speculation. The name comes from camera obscura — the device that projects an external scene into a chamber so you can actually examine it. That's the product's whole job: take your footprint, which normally exists as scattered, unexamined fragments, and project it into something you can look at directly.

### Scope discipline (your note, and it's the right call)
Three data sources only: LinkedIn URL, GitHub username, portfolio URL, plus an optional bio field. No email scraping, no breach-database lookups, no social media beyond these two platforms, no continuous monitoring. The demo lives or dies on the 3D graph making *one* compound risk feel obvious and real — adding more input sources multiplies agent-prompt complexity and testing surface without adding to that single moment. If you're tempted to add a fourth source mid-build, that's the signal to stop and polish the graph instead.

### Pipeline (7 steps)
1. **Footprint submission** — the three sources above, self-submitted only.
2. **Exposure Intelligence Engine** — normalizes submitted input into structured evidence and an exposure graph.
3. **Three parallel specialist agents** — identity/OSINT, social engineering, technical/infra — one Supabase Edge Function fanning out to three LLM calls. Every finding requires a `source_reference` tying it to specifically submitted data; no reference, no finding.
4. **Correlation + Auditor pass** — a deterministic code gate auto-rejects any finding with a missing or placeholder source_reference before it reaches the model. Surviving findings go to an Auditor LLM call that checks whether the claim is actually supported by its cited source, accepting or rejecting with a one-line reason. A separate correlation pass looks for pairs of accepted findings that combine into something worse than either alone.
5. **Deterministic Risk Engine** — pure code, no LLM. `contribution = evidence_quality × severity_weight(severity) × correlation_multiplier` per finding; sums to a 0–100 Exposure Rating; stores each finding's contribution for reuse.
6. **3D Exposure Graph** — Three.js visualization, center node (the user) connected to one node per accepted finding, correlation pairs drawn as an extra connecting line labeled with the combined risk on hover.
7. **What-If toggle** — client-side only; subtracts a finding's stored contribution instantly, labeled "Simulated — not yet verified."

### UI/UX — screen by screen

**Landing / submission screen.** Single-purpose, no navigation chrome to distract from the one action. Four fields (LinkedIn URL, GitHub username, portfolio URL, bio) in a vertical form, dark background, a single clear submit button. Loading state on submit shows a short, specific sequence of status text (e.g. "Analyzing identity signals…", "Analyzing technical exposure…", "Auditing findings…") rather than a generic spinner — this reinforces the multi-agent story before the user even sees the graph, costing nothing extra to build since you already have these stage names.

**Dashboard (main view).** Three.js graph occupies the visual center and majority of screen space — this is the thing judges remember, so nothing should compete with it for attention. Total Exposure Rating sits prominently above the graph, large and legible. Below or beside the graph, a side panel is empty/prompting ("Select a node to inspect") until a node is clicked.

**Node interaction.** Clicking a finding-node opens the side panel with: the claim in plain language, its source_reference (what it was actually drawn from), evidence_quality and severity shown as simple indicators (not raw numbers alone — a short bar or label reads faster), the recommended fix, the scoring breakdown line (`evidence_quality × severity_weight × correlation_multiplier = contribution`, with the finding's real numbers substituted in, never placeholder text), and the "Simulate fix" checkbox. Severity is color-coded directly on the graph node itself (green→red) so the overall risk shape is visible at a glance before clicking anything.

**Correlation visibility.** When two nodes are linked by a correlation pair, that connecting line should look visually distinct from the plain center-to-node lines — slightly thicker or a different color — so a judge scanning the graph can spot "oh, these two are talking to each other" without needing to click. Hovering (or tapping, if touch) the line surfaces the one-sentence combined_risk_description.

**Auditor panel.** Collapsed by default beneath the graph, header reading "{raw_count} raw findings → {accepted_count} confirmed." Expanding it lists every finding — accepted and rejected — grouped by agent category, each with its status and, for rejections, the one-line reason. This panel is unglamorous but it's the single UI element most directly answering the Responsible AI criterion, so it needs to be easy to find, not buried.

**What-If interaction.** Checking "Simulate fix" on a node: the node itself visually dims/desaturates to show it as mitigated, the total score updates immediately with no loading state (it's pure subtraction), and "Simulated — not yet verified" appears next to the adjusted total for as long as the checkbox stays checked. Unchecking reverts instantly.

**Visual tone.** Dark theme throughout — near-black background, light text, red/orange for high severity, green for low severity or mitigated nodes. Serious and investigative rather than playful; this is a tool revealing real risk, not a gamified dashboard.

### Judging criteria mapping (SLAY HACKS 2026 rubric)
- **Innovation & Originality (25%)** — connects separate exposure signals into attack paths instead of listing isolated issues; the correlation step is the specific feature answering this, so the demo must show at least one real correlated pair, not just individual findings.
- **Technical Implementation (25%)** — three parallel specialist agents, independent Auditor pass, deterministic (non-LLM) scoring engine, interactive 3D visualization. Demo-video proof point: show the Auditor panel's raw-vs-accepted count live.
- **Real-World Impact (20%)** — addresses a genuine, common problem (people's scattered public information combining into risk they can't see themselves). Demo-video proof point: the fictional developer example should land on one specific, plausible compound risk, not a generic "be careful online" message.
- **AI Integration & Responsible Use (15%)** — evidence-cited findings, visible rejection of unsupported claims, deterministic (not model-decided) final scoring, explicit "Simulated" labeling. This is your strongest category if all four of these are visibly demonstrated on screen, not just true in the backend.
- **UX & Presentation (15%)** — the graph must communicate, not decorate: clear center-to-node structure, distinct correlation lines, color-coded severity, visible scoring math, a convincing What-If moment.

### Demo narrative
"Your digital footprint tells a story. Obscura is the instrument that lets you actually see it." Walk a fictional developer's submitted profile through the pipeline on screen: agents analyzing (status text), Auditor rejecting a couple of raw findings visibly, the surviving attack path appearing in the graph with its correlation line highlighted, then the What-If toggle dropping the score live with the "Simulated" label visible. Submission text should cite the exact video timestamp for: the Auditor rejection count, the correlation example, the visible scoring formula, and the simulation label — one callout per rubric line, made impossible for a judge to miss.

### Stack
React, Three.js, Supabase (Postgres + Edge Functions, no standalone Node backend), custom deterministic scoring engine, LLM API.

### Deliberately cut
Live reassessment loop (second scoring pass), standalone Node.js backend, any data source beyond the three locked ones, continuous monitoring, user accounts/persistence beyond a single session unless you decide you want return visits — not currently in scope.
