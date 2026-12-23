# Deliberately out of scope (locked scope discipline)

These ideas came up during the build and were intentionally **not** added to the product:

- Additional input sources (email, breach databases, other social networks, personal domains).
- Continuous monitoring, background surveillance, scheduled re-scans, or notifications.
- User accounts, login, multi-assessment history, or a re-open/read-assessment endpoint.
- A fourth specialist agent or a second LLM-driven reassessment scoring loop.
- A standalone Node/Express API server.
- IP-pinning egress proxy for outbound portfolio retrieval (DNS answers and redirects are validated before every fetch; a proxy would be the next step if DNS-rebinding resistance needs to be stronger).
- Transactional SQL RPC for multi-table persistence (the Edge Function currently inserts findings, correlations, and score sequentially; validation prevents constraint conflicts, and an RPC is a reasonable hardening follow-up).
- Sending raw evidence or assessment results to any analytics, logging, or third-party service.

If one of these becomes in scope later, start a new phase rather than folding it into the current pipeline.
