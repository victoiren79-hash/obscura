import { useMemo, useState } from 'react';
import { formatScore, scoreTone } from './scoring.js';
import { formatHistoryTime } from './scanHistory.js';

const CHART_W = 640;
const CHART_H = 190;
const PAD = { top: 16, right: 18, bottom: 30, left: 38 };

export function TrendChart({ history = [], compact = false }) {
  const ordered = useMemo(() => [...history].reverse().slice(-14), [history]);
  const innerW = CHART_W - PAD.left - PAD.right;
  const innerH = CHART_H - PAD.top - PAD.bottom;

  if (ordered.length === 0) {
    return (
      <div className="trend-chart">
        <div className="trend-empty">
          No completed scans yet. Run a scan to start building the exposure timeline.
        </div>
      </div>
    );
  }

  const xFor = (index) =>
    ordered.length === 1 ? PAD.left + innerW / 2 : PAD.left + (index / (ordered.length - 1)) * innerW;
  const yFor = (score) => PAD.top + (1 - Math.max(0, Math.min(100, score)) / 100) * innerH;
  const points = ordered.map((entry, index) => ({
    x: xFor(index),
    y: yFor(entry.score),
    entry,
    index,
  }));
  const linePath = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)},${point.y.toFixed(1)}`)
    .join(' ');
  const baseline = (PAD.top + innerH).toFixed(1);
  const areaPath =
    points.length > 1
      ? `${linePath} L${points[points.length - 1].x.toFixed(1)},${baseline} L${points[0].x.toFixed(1)},${baseline} Z`
      : '';
  const labelEvery = Math.max(1, Math.ceil(points.length / 5));

  return (
    <div className={`trend-chart ${compact ? 'is-compact' : ''}`}>
      <svg
        viewBox={`0 0 ${CHART_W} ${CHART_H}`}
        role="img"
        aria-label={`Exposure score trend across ${ordered.length} saved scan${ordered.length === 1 ? '' : 's'}`}
      >
        <defs>
          <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.26" />
            <stop offset="100%" stopColor="#22d3ee" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="trendLine" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#22d3ee" />
            <stop offset="55%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#a78bfa" />
          </linearGradient>
        </defs>

        {[0, 25, 50, 75, 100].map((tick) => (
          <g key={tick}>
            <line
              x1={PAD.left}
              x2={CHART_W - PAD.right}
              y1={yFor(tick)}
              y2={yFor(tick)}
              className="trend-grid-line"
            />
            <text x={PAD.left - 8} y={yFor(tick) + 3} textAnchor="end" className="trend-axis-label">
              {tick}
            </text>
          </g>
        ))}

        {points.length > 1 ? <path d={areaPath} fill="url(#trendFill)" /> : null}
        {points.length > 1 ? (
          <path
            d={linePath}
            fill="none"
            stroke="url(#trendLine)"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}

        {points.map((point) => (
          <g key={point.entry.id}>
            <circle
              cx={point.x}
              cy={point.y}
              r="10"
              className={`trend-point-halo tone-${scoreTone(point.entry.score)}`}
            />
            <circle
              cx={point.x}
              cy={point.y}
              r="4.5"
              className={`trend-point tone-${scoreTone(point.entry.score)}`}
            >
              <title>
                {`${point.entry.profile.label} · ${formatScore(point.entry.score)} / 100 · ${formatHistoryTime(point.entry.savedAt)}`}
              </title>
            </circle>
            {point.index % labelEvery === 0 || point.index === points.length - 1 ? (
              <text x={point.x} y={CHART_H - 8} textAnchor="middle" className="trend-axis-label">
                {point.entry.profile.label.length > 13
                  ? `${point.entry.profile.label.slice(0, 12)}…`
                  : point.entry.profile.label}
              </text>
            ) : null}
          </g>
        ))}
      </svg>

      {compact && ordered.length > 1 ? (
        <div className="trend-foot">
          <span>First scan {formatScore(ordered[0].score)}</span>
          <span>Latest {formatScore(ordered[ordered.length - 1].score)}</span>
        </div>
      ) : null}
    </div>
  );
}

export function ScanRow({ entry, onOpenScan, onDeleteScan, showDelete = false }) {
  const tone = scoreTone(entry.score);
  return (
    <li className="scan-row">
      <span className={`scan-tone-dot tone-${tone}`} aria-hidden="true" />
      <div className="scan-row-main">
        <div className="scan-row-title">
          <strong>{entry.profile.label}</strong>
          {entry.isTestFixture ? <span className="scan-tag">Fixture</span> : null}
        </div>
        <span className="scan-row-sub">
          {formatHistoryTime(entry.savedAt)} · {entry.acceptedCount}/{entry.rawCount} confirmed ·{' '}
          {entry.pathCount} path{entry.pathCount === 1 ? '' : 's'}
        </span>
      </div>
      <div className="scan-row-score">
        <span className={`scan-score tone-${tone}`}>{formatScore(entry.score)}</span>
        <span className="scan-score-max">/ 100</span>
      </div>
      <div className="scan-row-actions">
        <button type="button" className="text-button" onClick={() => onOpenScan?.(entry)}>
          Open →
        </button>
        {showDelete ? (
          <button
            type="button"
            className="text-button scan-delete"
            onClick={() => onDeleteScan?.(entry.id)}
          >
            Delete
          </button>
        ) : null}
      </div>
    </li>
  );
}

export function RecentScans({ history = [], onOpenScan }) {
  const recent = history.slice(0, 4);
  if (recent.length === 0) {
    return <p className="history-empty">No saved scans yet.</p>;
  }
  return (
    <ul className="scan-list is-compact">
      {recent.map((entry) => (
        <ScanRow key={entry.id} entry={entry} onOpenScan={onOpenScan} />
      ))}
    </ul>
  );
}

export default function HistoryPage({
  history = [],
  onOpenScan,
  onDeleteScan,
  onClearHistory,
  onNavigate,
}) {
  const [profileFilter, setProfileFilter] = useState('all');

  const profiles = useMemo(() => {
    const seen = new Set();
    for (const entry of history) {
      if (entry?.profile?.label) seen.add(entry.profile.label);
    }
    return [...seen];
  }, [history]);

  const filtered =
    profileFilter === 'all'
      ? history
      : history.filter((entry) => entry.profile.label === profileFilter);

  const latest = history[0] ?? null;
  const previous = history[1] ?? null;
  const delta = latest && previous ? latest.score - previous.score : null;

  return (
    <div className="history-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">Local archive</span>
          <h1>Past scans</h1>
          <p>
            Every completed assessment is saved in this browser&apos;s localStorage — no account
            required. Open any saved scan to revisit its map, findings, and fixes, or compare
            profiles and scores over time.
          </p>
        </div>
        {history.length > 0 ? (
          <div className="page-heading-actions">
            <button type="button" className="btn btn-ghost btn-small" onClick={onClearHistory}>
              Clear history
            </button>
          </div>
        ) : null}
      </div>

      <div className="stat-grid">
        <article className="stat-card">
          <span className="stat-label">Total scans</span>
          <strong className="stat-value">{history.length}</strong>
          <span className="stat-foot">Stored locally · newest first</span>
        </article>
        <article className="stat-card">
          <span className="stat-label">Profiles tracked</span>
          <strong className="stat-value">{profiles.length}</strong>
          <span className="stat-foot">
            {profiles.length > 0 ? profiles.slice(0, 2).join(' · ') : 'No profiles yet'}
          </span>
        </article>
        <article className="stat-card">
          <span className="stat-label">Latest score</span>
          <strong className="stat-value">{latest ? formatScore(latest.score) : '—'}</strong>
          <span className="stat-foot">
            {latest ? `${latest.profile.label} · / 100` : 'Run a scan to begin'}
          </span>
        </article>
        <article className="stat-card">
          <span className="stat-label">Change vs previous</span>
          <strong
            className={`stat-value ${
              delta === null ? '' : delta > 0 ? 'is-up' : delta < 0 ? 'is-down' : ''
            }`}
          >
            {delta === null ? '—' : `${delta > 0 ? '+' : ''}${delta.toFixed(1)}`}
          </strong>
          <span className="stat-foot">
            {delta === null
              ? 'Needs two scans on this browser'
              : delta > 0
                ? 'Exposure increased'
                : delta < 0
                  ? 'Exposure decreased'
                  : 'No change'}
          </span>
        </article>
      </div>

      <section className="panel history-chart-panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Timeline</span>
            <h2>Exposure score over time</h2>
          </div>
          {profiles.length > 0 ? (
            <div className="profile-chips" role="group" aria-label="Filter history by profile">
              <button
                type="button"
                className={`profile-chip ${profileFilter === 'all' ? 'is-active' : ''}`}
                onClick={() => setProfileFilter('all')}
              >
                All profiles
              </button>
              {profiles.map((label) => (
                <button
                  key={label}
                  type="button"
                  className={`profile-chip ${profileFilter === label ? 'is-active' : ''}`}
                  onClick={() => setProfileFilter(label)}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="history-chart-body">
          <TrendChart history={filtered} />
        </div>
      </section>

      <section className="panel history-list-panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Archive</span>
            <h2>
              {filtered.length} saved scan{filtered.length === 1 ? '' : 's'}
            </h2>
          </div>
          <button type="button" className="btn btn-primary btn-small" onClick={() => onNavigate?.('new-scan')}>
            Run new scan
          </button>
        </div>
        {filtered.length === 0 ? (
          <div className="history-empty-block">
            <p>
              {history.length === 0
                ? 'No scans stored in this browser yet. Start an assessment to build your history.'
                : 'No scans for this profile filter.'}
            </p>
          </div>
        ) : (
          <ul className="scan-list">
            {filtered.map((entry) => (
              <ScanRow
                key={entry.id}
                entry={entry}
                onOpenScan={onOpenScan}
                onDeleteScan={onDeleteScan}
                showDelete
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
