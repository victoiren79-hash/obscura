import { Fragment } from 'react';
import {
  AGENT_SHORT_LABELS,
  SEVERITY_LABELS,
} from './constants.js';
import {
  formatNumber,
  formatScore,
  scoreTone,
} from './scoring.js';

const TONE_LABELS = {
  low: 'Low exposure',
  moderate: 'Moderate exposure',
  high: 'High exposure',
  critical: 'Critical exposure',
};

export function pad(index) {
  return String(index + 1).padStart(2, '0');
}

export function DomainStrip({ model }) {
  const totalContribution = model.entries.reduce(
    (sum, entry) => sum + entry.breakdown.stored,
    0,
  );

  if (model.domainStats.length === 0) return null;

  return (
    <div className="domain-block" aria-label="Exposure by domain">
      <div className="domain-head">
        <span className="eyebrow">By domain</span>
        <span>{model.entries.length} signals</span>
      </div>
      <ul className="domain-list">
        {model.domainStats.map((domain) => {
          const share = totalContribution > 0 ? (domain.contribution / totalContribution) * 100 : 0;
          return (
            <li
              className={`domain-item domain-${domain.category}`}
              key={domain.category}
              title={domain.description}
            >
              <div className="domain-item-top">
                <strong>{domain.shortLabel}</strong>
                <span>
                  {domain.count} · {formatNumber(domain.contribution)} pts
                </span>
              </div>
              <div className="domain-track" aria-hidden="true">
                <span style={{ width: `${Math.max(5, share)}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function VerdictBrief({ model, acceptedCount, rawCount, displayedScore, simulationActive }) {
  const tone = scoreTone(displayedScore);
  const pathCount = model.paths.length;
  const headline =
    pathCount > 0
      ? `${acceptedCount} confirmed exposure${acceptedCount === 1 ? '' : 's'} ${
          acceptedCount === 1 ? 'creates' : 'create'
        } ${pathCount} connected attack path${pathCount === 1 ? '' : 's'}.`
      : `${acceptedCount} confirmed exposure${acceptedCount === 1 ? '' : 's'}. No connected attack paths confirmed.`;

  const connectedSentence =
    model.correlatedCount > 0
      ? `${model.correlatedCount} of ${acceptedCount} confirmed findings join ${pathCount} confirmed correlation${
          pathCount === 1 ? '' : 's'
        }, adding the ×1.5 multiplier where separate public details reinforce one another.`
      : 'No confirmed correlations were found, so every surviving finding keeps the base ×1.0 multiplier.';

  const isolatedSentence =
    model.isolated.length > 0
      ? ` ${model.isolated.length} signal${model.isolated.length === 1 ? '' : 's'} remain${
          model.isolated.length === 1 ? 's' : ''
        } isolated at ×1.0.`
      : '';

  return (
    <aside className="panel verdict-card" id="verdict" aria-label="Assessment verdict">
      <div className="verdict-top">
        <span className="eyebrow">Assessment verdict</span>
        <span className="verdict-meta">
          {acceptedCount} confirmed / {rawCount} raw
        </span>
      </div>
      <h2 className="verdict-headline">{headline}</h2>
      <p className="verdict-lede">
        {connectedSentence}
        {isolatedSentence}
      </p>

      <dl className="verdict-list">
        <div className="verdict-row verdict-row-primary">
          <dt>Overall risk</dt>
          <dd>
            {TONE_LABELS[tone] ?? 'Exposure'}
            <small>
              {formatScore(displayedScore)} / 100{simulationActive ? ' · preview' : ''}
            </small>
          </dd>
        </div>
        <div className="verdict-row">
          <dt>Peak severity</dt>
          <dd>
            {model.overallSeverityLabel} <small>/ 5</small>
          </dd>
        </div>
        <div className="verdict-row">
          <dt>Connected</dt>
          <dd>
            {model.correlatedCount} <small>of {acceptedCount}</small>
          </dd>
        </div>
      </dl>

      <DomainStrip model={model} />
    </aside>
  );
}

export function FindingIndex({ entries, selectedFindingId, onSelectFinding }) {
  return (
    <div className="finding-index" data-testid="finding-index">
      <div className="finding-index-head">
        <span className="eyebrow">Finding register</span>
        <span>{entries.length} confirmed</span>
      </div>
      <ul className="finding-index-list">
        {entries.map(({ finding, index, breakdown }) => (
          <li key={finding.id}>
            <button
              type="button"
              className={`finding-index-item ${
                selectedFindingId === finding.id ? 'is-active' : ''
              }`}
              onClick={() => onSelectFinding?.(finding.id)}
              aria-pressed={selectedFindingId === finding.id}
            >
              <span className="finding-index-num">{pad(index)}</span>
              <span className="finding-index-main">
                <span className="finding-index-claim">{finding.claim}</span>
                <span className="finding-index-meta">
                  <span
                    className={`severity-swatch severity-${finding.severity}`}
                    aria-hidden="true"
                  />
                  {AGENT_SHORT_LABELS[finding.agent_category] ?? finding.agent_category} · Sev{' '}
                  {finding.severity} · {formatNumber(breakdown.stored)} pts
                  {breakdown.multiplier > 1 ? (
                    <em className="finding-index-mult">×1.5</em>
                  ) : null}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function EmptyInspector({ entries, selectedFindingId, onSelectFinding }) {
  return (
    <div className="empty-inspector" data-testid="empty-inspector">
      <div className="empty-inspector-intro">
        <span className="empty-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="6.5" />
            <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
            <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
          </svg>
        </span>
        <h3>Select a node to inspect</h3>
        <p>
          Pick a numbered marker on the map or a finding from the register. Its evidence, scoring
          math, and correlation partner open here.
        </p>
      </div>

      {entries.length > 0 ? (
        <FindingIndex
          entries={entries}
          selectedFindingId={selectedFindingId}
          onSelectFinding={onSelectFinding}
        />
      ) : (
        <p className="muted small">No accepted findings survived the Auditor.</p>
      )}
    </div>
  );
}

export function AttackPathLedger({ model, selectedFindingId, onSelectFinding }) {
  return (
    <div className="path-ledger" data-testid="attack-paths">
      <div className="path-ledger-head">
        <div>
          <span className="eyebrow">Confirmed connections</span>
          <h3>Why these findings form a path</h3>
        </div>
        <p>
          Each path is a confirmed correlation from the pipeline — not a thematic grouping. Read
          top to bottom to see what an attacker can combine.
        </p>
      </div>

      {model.paths.length > 0 ? (
        <div className="path-grid">
          {model.paths.map((path) => {
            const pathActive = path.entries.some(
              (entry) => entry.finding.id === selectedFindingId,
            );
            return (
              <article className={`path-card ${pathActive ? 'is-active' : ''}`} key={path.key}>
                <header className="path-card-head">
                  <div className="path-card-title">
                    <span className="path-number">Path {pad(path.number - 1)}</span>
                    <span className={`path-risk path-risk-${path.severity}`}>
                      {path.severityLabel} risk
                    </span>
                  </div>
                  <span className="path-multiplier">Confirmed ×1.5</span>
                </header>

                <div className="path-chain">
                  {path.entries.map((entry, entryIndex) => (
                    <Fragment key={entry.finding.id}>
                      {entryIndex > 0 ? (
                        <div className="path-connector" aria-hidden="true">
                          <span className="path-connector-line" />
                          <span className="path-connector-label">combines with</span>
                        </div>
                      ) : null}
                      <button
                        type="button"
                        className={`path-node ${
                          selectedFindingId === entry.finding.id ? 'is-selected' : ''
                        }`}
                        onClick={() => onSelectFinding?.(entry.finding.id)}
                      >
                        <span className="path-node-head">
                          <span className="path-node-id">Finding {pad(entry.index)}</span>
                          <span className={`severity-tag severity-tag-${entry.finding.severity}`}>
                            {SEVERITY_LABELS[entry.finding.severity] ?? 'Moderate'}
                          </span>
                        </span>
                        <span className="path-node-claim">{entry.finding.claim}</span>
                        <span className="path-node-foot">
                          <span>{AGENT_SHORT_LABELS[entry.finding.agent_category]}</span>
                          <span>{formatNumber(entry.breakdown.stored)} pts</span>
                        </span>
                      </button>
                    </Fragment>
                  ))}
                </div>

                <div className="path-opportunity">
                  <span className="path-opportunity-label">What this enables</span>
                  <p>{path.description}</p>
                </div>

                <footer className="path-card-foot">
                  <span className="path-math">
                    {formatNumber(path.entries[0].breakdown.stored)} +{' '}
                    {formatNumber(path.entries[1].breakdown.stored)} ={' '}
                    <strong>{formatNumber(path.contribution)}</strong> combined contribution
                  </span>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => onSelectFinding?.(path.entries[0].finding.id)}
                  >
                    Open chain →
                  </button>
                </footer>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="path-empty">
          <span className="eyebrow">No confirmed correlations</span>
          <p>
            No accepted findings were linked into a correlation pair. Every surviving finding keeps
            the base ×1.0 multiplier.
          </p>
        </div>
      )}

      {model.isolated.length > 0 ? (
        <div className="isolated-row">
          <div className="isolated-head">
            <span className="eyebrow">Isolated signals</span>
            <span>Not part of a confirmed pair · base multiplier ×1.0</span>
          </div>
          <div className="isolated-grid">
            {model.isolated.map((entry) => (
              <button
                type="button"
                key={entry.finding.id}
                className={`isolated-item ${
                  selectedFindingId === entry.finding.id ? 'is-selected' : ''
                }`}
                onClick={() => onSelectFinding?.(entry.finding.id)}
              >
                <span className="isolated-item-head">
                  <span className="path-node-id">Finding {pad(entry.index)}</span>
                  <span className={`severity-tag severity-tag-${entry.finding.severity}`}>
                    {SEVERITY_LABELS[entry.finding.severity] ?? 'Moderate'}
                  </span>
                </span>
                <span className="isolated-claim">{entry.finding.claim}</span>
                <span className="isolated-meta">
                  {AGENT_SHORT_LABELS[entry.finding.agent_category]} ·{' '}
                  {formatNumber(entry.breakdown.stored)} pts
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
