import { useEffect, useMemo, useState } from 'react';
import { AGENT_CATEGORIES, AGENT_LABELS } from './constants.js';

/**
 * Collapsible audit trail. Collapsed by default; preserves and displays every
 * finding — accepted and rejected — grouped by the agent that produced it.
 */
export default function AuditorPanel({
  findings = [],
  rawCount = 0,
  acceptedCount = 0,
  initialExpanded = false,
}) {
  // Collapsed by default everywhere; the dedicated Audit trail page opts into
  // starting expanded once it mounts.
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (initialExpanded) setExpanded(true);
  }, [initialExpanded]);

  const grouped = useMemo(() => {
    const map = Object.fromEntries(AGENT_CATEGORIES.map((category) => [category, []]));
    for (const finding of findings) {
      if (map[finding.agent_category]) map[finding.agent_category].push(finding);
    }
    return map;
  }, [findings]);

  return (
    <section className={`auditor-panel ${expanded ? 'is-expanded' : ''}`} aria-label="Independent Auditor">
      <button
        type="button"
        className="auditor-header"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        aria-controls="auditor-trail"
        data-testid="auditor-toggle"
      >
        <span className="auditor-heading">
          <span className="eyebrow">03 · Audit ledger</span>
          <span className="auditor-summary" data-testid="auditor-summary">
            {rawCount} raw findings → {acceptedCount} confirmed.
          </span>
        </span>
        <span className="auditor-toggle-hint">
          <span>Independent Auditor</span>
          <span>{expanded ? 'Hide trail' : 'View trail'}</span>
          <span className={`chevron ${expanded ? 'is-open' : ''}`} aria-hidden="true">
            ▾
          </span>
        </span>
      </button>

      {expanded ? (
        <div className="auditor-body" id="auditor-trail" data-testid="auditor-body">
          <p className="auditor-explainer">
            Nothing is hidden. A deterministic code gate first rejects findings with missing,
            placeholder, or unmatched source references. An independent model audit then checks each
            remaining claim against the exact evidence it cites, and deterministic deduplication
            collapses competing agents&apos; near-duplicate findings on the same evidence. Rejected
            findings stay here with their reasons.
          </p>

          <div className="auditor-groups">
            {AGENT_CATEGORIES.map((category) => {
              const items = grouped[category] ?? [];
              const confirmed = items.filter((finding) => finding.status === 'accepted').length;
              const rejected = items.length - confirmed;
              return (
                <div className="auditor-group" key={category} data-testid={`auditor-group-${category}`}>
                  <div className="auditor-group-head">
                    <h3>{AGENT_LABELS[category]}</h3>
                    <span className="auditor-group-count">
                      {confirmed} confirmed · {rejected} rejected
                    </span>
                  </div>

                  {items.length === 0 ? (
                    <p className="muted small auditor-empty">No findings returned by this agent.</p>
                  ) : (
                    <ul className="auditor-list">
                      {items.map((finding, index) => {
                        const isRejected = finding.status === 'rejected';
                        return (
                          <li
                            key={finding.id ?? `${category}-${index}`}
                            className={`auditor-item auditor-item-${finding.status}`}
                            data-status={finding.status}
                          >
                            <div className="auditor-item-top">
                              <span className={`status-pill status-${finding.status}`}>
                                {isRejected ? 'Rejected' : 'Confirmed'}
                              </span>
                              <code className="auditor-ref">
                                {finding.source_reference || '(no source reference)'}
                              </code>
                            </div>
                            <p className="auditor-claim">{finding.claim}</p>
                            {isRejected ? (
                              <p className="auditor-reason">
                                <span className="auditor-detail-label">Rejection reason</span>
                                {finding.rejection_reason || 'No reason recorded.'}
                              </p>
                            ) : (
                              <p className="auditor-fix">
                                <span className="auditor-detail-label">Recommended fix</span>
                                {finding.recommended_fix}
                              </p>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
}
