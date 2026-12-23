import { useMemo, useState } from 'react';
import ErrorBoundary from './ErrorBoundary.jsx';
import FindingPanel from './FindingPanel.jsx';
import {
  AGENT_CATEGORIES,
  AGENT_LABELS,
  AGENT_SHORT_LABELS,
  SEVERITY_LABELS,
} from './constants.js';
import { formatNumber, getContributionBreakdown } from './scoring.js';

const SEVERITY_FILTERS = [
  { id: 'all', label: 'Any severity' },
  { id: 'high', label: 'High+' },
  { id: 'moderate', label: 'Moderate' },
  { id: 'low', label: 'Low' },
];

export default function FindingsPage({
  acceptedFindings = [],
  correlations = [],
  selectedFindingId = null,
  selectedFinding = null,
  selectedIndex = -1,
  selectedEvidence = null,
  selectedFixed = false,
  fixedFindingIds = new Set(),
  allFixed = false,
  onSelectFinding,
  onClearSelection,
  onToggleFixed,
  onToggleAllFixed,
}) {
  const [agentFilter, setAgentFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [query, setQuery] = useState('');

  const entries = useMemo(
    () =>
      acceptedFindings.map((finding, index) => ({
        finding,
        index,
        breakdown: getContributionBreakdown(finding, correlations),
      })),
    [acceptedFindings, correlations],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return entries.filter(({ finding }) => {
      if (agentFilter !== 'all' && finding.agent_category !== agentFilter) return false;
      if (severityFilter === 'high' && finding.severity < 4) return false;
      if (severityFilter === 'moderate' && finding.severity !== 3) return false;
      if (severityFilter === 'low' && finding.severity > 2) return false;
      if (!needle) return true;
      return [finding.claim, finding.recommended_fix, finding.source_reference]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle));
    });
  }, [entries, agentFilter, severityFilter, query]);

  return (
    <div className="findings-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">Evidence register</span>
          <h1>Findings</h1>
          <p>
            Every confirmed finding with its cited evidence, severity, scoring math, and
            remediation. Unsupported claims are excluded here and preserved in the audit trail.
          </p>
        </div>
        <div className="page-heading-actions">
          {acceptedFindings.length > 0 ? (
            <button
              type="button"
              className={`btn btn-ghost btn-small ${allFixed ? 'is-active' : ''}`}
              onClick={onToggleAllFixed}
              aria-pressed={allFixed}
              data-testid="fix-all-issues-findings"
            >
              {allFixed ? 'Clear all fixed' : 'Fix all issues'}
            </button>
          ) : null}
          <div className="page-heading-stats">
            <span>
              <strong>{acceptedFindings.length}</strong> confirmed
            </span>
            <span>
              <strong>{filtered.length}</strong> shown
            </span>
          </div>
        </div>
      </div>

      <div className="findings-layout">
        <section className="panel findings-browser" aria-label="Findings list">
          <div className="findings-controls">
            <input
              type="search"
              className="findings-search"
              placeholder="Search claims, fixes, source references…"
              aria-label="Search findings"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <div className="findings-filter-row" role="group" aria-label="Filter by agent">
              <button
                type="button"
                className={`filter-chip ${agentFilter === 'all' ? 'is-active' : ''}`}
                onClick={() => setAgentFilter('all')}
              >
                All agents
              </button>
              {AGENT_CATEGORIES.map((category) => (
                <button
                  key={category}
                  type="button"
                  className={`filter-chip ${agentFilter === category ? 'is-active' : ''}`}
                  onClick={() => setAgentFilter(category)}
                >
                  {AGENT_SHORT_LABELS[category]}
                </button>
              ))}
            </div>
            <div className="findings-filter-row" role="group" aria-label="Filter by severity">
              {SEVERITY_FILTERS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={`filter-chip ${severityFilter === option.id ? 'is-active' : ''}`}
                  onClick={() => setSeverityFilter(option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <ul className="findings-list">
            {filtered.length === 0 ? (
              <li className="findings-empty">No findings match these filters.</li>
            ) : (
              filtered.map(({ finding, index, breakdown }) => (
                <li key={finding.id}>
                  <button
                    type="button"
                    className={`findings-item ${
                      selectedFindingId === finding.id ? 'is-active' : ''
                    } ${fixedFindingIds?.has?.(finding.id) ? 'is-fixed' : ''}`}
                    onClick={() => onSelectFinding?.(finding.id)}
                    aria-pressed={selectedFindingId === finding.id}
                  >
                    <span className="findings-item-top">
                      <span className="findings-item-num">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span className="findings-item-tags">
                        <span className={`severity-tag severity-tag-${finding.severity}`}>
                          {SEVERITY_LABELS[finding.severity] ?? 'Moderate'}
                        </span>
                        {fixedFindingIds?.has?.(finding.id) ? (
                          <span className="findings-item-fixed">Fixed</span>
                        ) : null}
                        <span className="findings-item-pts">
                          {formatNumber(breakdown.stored)} pts
                          {breakdown.multiplier > 1 ? ' · ×1.5' : ''}
                        </span>
                      </span>
                    </span>
                    <span className="findings-item-claim">{finding.claim}</span>
                    <span className="findings-item-meta">
                      {AGENT_LABELS[finding.agent_category] ?? finding.agent_category} · evidence
                      quality {finding.evidence_quality}/5
                    </span>
                  </button>
                </li>
              ))
            )}
          </ul>
        </section>

        <section className="panel findings-detail" aria-label="Finding detail">
          {selectedFinding ? (
            <ErrorBoundary
              key={selectedFinding.id}
              fallback={
                <div className="finding-error" role="alert" data-testid="finding-error">
                  <strong>This finding could not be displayed.</strong>
                  <p>
                    The rest of the assessment is still available. Select another finding or
                    return to the register.
                  </p>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => onClearSelection?.()}
                  >
                    Back to findings
                  </button>
                </div>
              }
            >
              <FindingPanel
                key={selectedFinding.id}
                finding={selectedFinding}
                findingIndex={selectedIndex}
                acceptedFindings={acceptedFindings}
                correlations={correlations}
                evidenceItem={selectedEvidence}
                isFixed={selectedFixed}
                allFixed={allFixed}
                onToggleFixed={onToggleFixed}
                onToggleAllFixed={onToggleAllFixed}
                onSelectFinding={onSelectFinding}
                onClearSelection={onClearSelection}
              />
            </ErrorBoundary>
          ) : (
            <div className="findings-placeholder">
              <span className="empty-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="6.5" />
                  <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
                  <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
                </svg>
              </span>
              <h2>Select a finding</h2>
              <p>
                Choose a finding from the register to inspect its evidence, scoring breakdown,
                correlation partner, and remediation.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
