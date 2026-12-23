import {
  AGENT_LABELS,
  EVIDENCE_QUALITY_LABELS,
  ORIGIN_LABELS,
  SEVERITY_LABELS,
} from './constants.js';
import {
  formatMultiplier,
  formatNumber,
  getContributionBreakdown,
} from './scoring.js';

function Indicator({ label, value, max, descriptor, tone, severity }) {
  const toneClass = tone === 'severity' ? ` severity-${severity}` : ' indicator-quality';
  return (
    <div className={`indicator indicator-${tone}${toneClass}`}>
      <div className="indicator-head">
        <span className="indicator-label">{label}</span>
        <span className="indicator-value">
          <strong>{value}/{max}</strong>
          <em>{descriptor}</em>
        </span>
      </div>
      <div
        className="indicator-bars"
        role="img"
        aria-label={`${label}: ${value} out of ${max} (${descriptor})`}
      >
        {Array.from({ length: max }, (_, index) => (
          <span key={index} className={index < value ? 'is-filled' : ''} />
        ))}
      </div>
    </div>
  );
}

export default function FindingPanel({
  finding,
  findingIndex,
  acceptedFindings = [],
  correlations = [],
  evidenceItem = null,
  isFixed = false,
  allFixed = false,
  onToggleFixed,
  onToggleAllFixed,
  onSelectFinding,
  onClearSelection,
}) {
  if (!finding || typeof finding !== 'object') {
    return (
      <div className="finding-error" role="alert" data-testid="finding-panel-error">
        <strong>This finding could not be displayed.</strong>
        <p>Select another finding or return to the register.</p>
        <button type="button" className="text-button" onClick={() => onClearSelection?.()}>
          Back to findings
        </button>
      </div>
    );
  }

  const safeAccepted = Array.isArray(acceptedFindings)
    ? acceptedFindings.filter((entry) => entry && typeof entry === 'object')
    : [];
  const safeCorrelations = Array.isArray(correlations)
    ? correlations.filter((correlation) => correlation && typeof correlation === 'object')
    : [];
  const sourceReference =
    typeof finding.source_reference === 'string' ? finding.source_reference.trim() : '';
  const sourceType = sourceReference ? sourceReference.split(':')[0] || 'source' : 'source';
  const claim =
    typeof finding.claim === 'string' && finding.claim.trim()
      ? finding.claim
      : 'No claim text was recorded for this finding.';
  const recommendedFix =
    typeof finding.recommended_fix === 'string' && finding.recommended_fix.trim()
      ? finding.recommended_fix
      : 'No recommended fix was recorded for this finding.';
  const agentLabel = AGENT_LABELS[finding.agent_category] ?? finding.agent_category ?? 'Unknown';

  const breakdown = getContributionBreakdown(finding, safeCorrelations);
  const indexById = new Map(safeAccepted.map((entry, index) => [entry.id, index]));

  const partnerPairs = safeCorrelations
    .filter(
      (correlation) =>
        correlation.finding_id_a === finding.id || correlation.finding_id_b === finding.id,
    )
    .map((correlation) => {
      const partnerId =
        correlation.finding_id_a === finding.id
          ? correlation.finding_id_b
          : correlation.finding_id_a;
      return {
        correlation,
        partner: safeAccepted.find((entry) => entry.id === partnerId) ?? null,
      };
    })
    .filter((entry) => entry.partner);

  const displayIndex = String(
    typeof findingIndex === 'number' && findingIndex >= 0 ? findingIndex + 1 : 0,
  ).padStart(2, '0');

  return (
    <article
      className="finding-panel"
      data-testid="finding-panel"
      aria-label={`Finding ${displayIndex}`}
    >
      <div className="inspector-topline">
        <button
          type="button"
          className="back-button"
          onClick={() => onClearSelection?.()}
          data-testid="back-to-findings"
        >
          <span aria-hidden="true">←</span> All findings
        </button>
        <span className="finding-nav-count">Dossier {displayIndex}</span>
      </div>

      <header className="finding-head">
        <div className="finding-head-main">
          <span className="eyebrow">Finding {displayIndex} · confirmed</span>
          <h2 className="finding-claim">{claim}</h2>
          <div className="finding-tags">
            <span className={`agent-tag agent-tag-${finding.agent_category}`}>
              {agentLabel}
            </span>
            <span className="source-type-tag">{sourceType}</span>
            {isFixed ? <span className="simulated-chip">Marked as fixed</span> : null}
          </div>
        </div>
        <span className="status-pill status-accepted">Confirmed</span>
      </header>

      <div className="finding-body">
        <section className="finding-section">
          <h3 className="section-label">Source reference</h3>
          <code className="source-ref" data-testid="finding-source">
            {sourceReference || 'No source reference recorded'}
          </code>
          {evidenceItem ? (
            <>
              <p className="source-origin">
                {ORIGIN_LABELS[evidenceItem.origin] ?? evidenceItem.origin} · {evidenceItem.label}
              </p>
              <details className="evidence-details">
                <summary>View captured evidence</summary>
                <pre>{evidenceItem.content}</pre>
              </details>
            </>
          ) : (
            <p className="source-origin">Matched against the collected evidence catalog.</p>
          )}
        </section>

        <section className="finding-section">
          <h3 className="section-label">Assessment</h3>
          <div className="indicator-stack">
            <Indicator
              label="Severity"
              value={finding.severity}
              max={5}
              descriptor={SEVERITY_LABELS[finding.severity] ?? 'Unknown'}
              tone="severity"
              severity={finding.severity}
            />
            <Indicator
              label="Evidence quality"
              value={finding.evidence_quality}
              max={5}
              descriptor={EVIDENCE_QUALITY_LABELS[finding.evidence_quality] ?? 'Unknown'}
              tone="quality"
            />
          </div>
        </section>

        <section className="finding-section finding-fix">
          <h3 className="section-label">Recommended fix</h3>
          <p className="fix-text">{recommendedFix}</p>
        </section>

        <section className="finding-section scoring-block">
          <h3 className="section-label">Contribution calculation</h3>
          <div className="formula" data-testid="finding-formula">
            <span>{breakdown.evidenceQuality}</span>
            <span className="formula-op" aria-hidden="true">×</span>
            <span>{breakdown.severityWeight}</span>
            <span className="formula-op" aria-hidden="true">×</span>
            <span>{formatMultiplier(breakdown.multiplier)}</span>
            <span className="formula-op" aria-hidden="true">=</span>
            <strong>{formatNumber(breakdown.stored)}</strong>
          </div>
          <p className="formula-caption">
            evidence quality × severity weight × correlation multiplier = stored contribution
          </p>
          <dl className="formula-legend">
            <div>
              <dt>Quality</dt>
              <dd>{breakdown.evidenceQuality}</dd>
            </div>
            <div>
              <dt>Weight</dt>
              <dd>{breakdown.severityWeight}</dd>
            </div>
            <div>
              <dt>Multiplier</dt>
              <dd>{formatMultiplier(breakdown.multiplier)}×</dd>
            </div>
            <div>
              <dt>Contribution</dt>
              <dd>{formatNumber(breakdown.stored)}</dd>
            </div>
          </dl>
        </section>

        <section className="finding-section">
          <div className="section-label-row">
            <h3 className="section-label">Correlation status</h3>
            {partnerPairs.length > 0 ? (
              <span className="correlation-chip">
                Correlated ×{formatMultiplier(breakdown.multiplier)}
              </span>
            ) : (
              <span className="base-chip">Base multiplier ×1.0</span>
            )}
          </div>

          {partnerPairs.length > 0 ? (
            <ul className="correlation-list">
              {partnerPairs.map(({ correlation, partner }) => {
                const partnerIndex = String((indexById.get(partner.id) ?? 0) + 1).padStart(
                  2,
                  '0',
                );
                return (
                  <li
                    key={
                      correlation.id ?? `${correlation.finding_id_a}-${correlation.finding_id_b}`
                    }
                    className="correlation-card"
                  >
                    <div className="correlation-card-head">
                      <span className="correlation-partner-label">
                        <span
                          className={`severity-swatch severity-${partner.severity}`}
                          aria-hidden="true"
                        />
                        Paired with Finding {partnerIndex}
                      </span>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => onSelectFinding?.(partner.id)}
                      >
                        Inspect →
                      </button>
                    </div>
                    <p>{correlation.combined_risk_description}</p>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="muted small">
              Not part of a confirmed correlation pair. This finding keeps the 1.0× multiplier.
            </p>
          )}
        </section>

        <section className={`simulate-block ${isFixed ? 'is-simulated' : ''}`}>
          <label className="simulate-toggle" htmlFor="mark-fixed">
            <input
              id="mark-fixed"
              type="checkbox"
              checked={isFixed}
              onChange={() => onToggleFixed?.(finding.id)}
              data-testid="mark-fixed"
            />
            <span className="simulate-copy">
              <strong>Mark as fixed</strong>
              <small>Preview this finding as resolved. The stored assessment is not changed.</small>
            </span>
          </label>
          {isFixed ? (
            <p className="simulated-label" role="status" data-testid="finding-fixed-label">
              Fixed — preview only
            </p>
          ) : null}
          {safeAccepted.length > 1 ? (
            <button
              type="button"
              className="text-button fix-all-link"
              onClick={() => onToggleAllFixed?.()}
              data-testid="fix-all-from-panel"
            >
              {allFixed ? 'Clear all fixed' : `Mark all ${safeAccepted.length} as fixed`}
            </button>
          ) : null}
        </section>
      </div>
    </article>
  );
}
