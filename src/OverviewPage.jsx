import ScoreBreakdown from './ScoreBreakdown.jsx';
import { VerdictBrief } from './reportParts.jsx';
import { RecentScans, TrendChart } from './HistoryPage.jsx';
import { formatNumber } from './scoring.js';

export default function OverviewPage({
  exposureModel,
  acceptedCount,
  rawCount,
  whatIf,
  displayedScore,
  selectedFinding,
  selectedBreakdown,
  history = [],
  evidenceCount = 0,
  fixedCount = 0,
  totalCount = 0,
  onOpenScan,
  onNavigate,
}) {
  const pathCount = exposureModel.paths.length;
  const rejectedCount = Math.max(0, rawCount - acceptedCount);

  return (
    <div className="overview-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">Command overview</span>
          <h1>Exposure overview</h1>
          <p>
            A live readout of this assessment. Stored values stay fixed; “mark as fixed”
            previews are calculated in the browser only.
          </p>
        </div>
        <div className="page-heading-actions">
          <button
            type="button"
            className="btn btn-ghost btn-small"
            onClick={() => onNavigate?.('data')}
          >
            Public data ({evidenceCount}) →
          </button>
          <button
            type="button"
            className="btn btn-primary btn-small"
            onClick={() => onNavigate?.('map')}
          >
            Open exposure map →
          </button>
        </div>
      </div>

      <div className="overview-top">
        <ScoreBreakdown
          displayedScore={displayedScore}
          originalScore={whatIf.originalScore}
          originalRawTotal={whatIf.originalRawTotal}
          removedContribution={whatIf.removedContribution}
          simulationActive={whatIf.simulationActive}
          selectedFinding={selectedFinding}
          selectedBreakdown={selectedBreakdown}
          fixedCount={fixedCount}
          totalCount={totalCount}
        />
        <VerdictBrief
          model={exposureModel}
          acceptedCount={acceptedCount}
          rawCount={rawCount}
          displayedScore={displayedScore}
          simulationActive={whatIf.simulationActive}
        />
      </div>

      <div className="stat-grid">
        <article className="stat-card">
          <span className="stat-label">Confirmed findings</span>
          <strong className="stat-value">{acceptedCount}</strong>
          <span className="stat-foot">{rejectedCount} rejected by gate &amp; Auditor</span>
        </article>
        <article className="stat-card">
          <span className="stat-label">Connected findings</span>
          <strong className="stat-value">{exposureModel.correlatedCount}</strong>
          <span className="stat-foot">
            {pathCount} attack path{pathCount === 1 ? '' : 's'} · ×1.5 applied
          </span>
        </article>
        <article className="stat-card">
          <span className="stat-label">Peak severity</span>
          <strong className="stat-value">{exposureModel.overallSeverityLabel}</strong>
          <span className="stat-foot">{exposureModel.overallSeverity} / 5 highest confirmed</span>
        </article>
        <article className="stat-card">
          <span className="stat-label">Stored raw total</span>
          <strong className="stat-value">{formatNumber(whatIf.originalRawTotal)}</strong>
          <span className="stat-foot">÷ 750 reference maximum</span>
        </article>
      </div>

      <div className="overview-lower">
        <section className="panel trend-panel">
          <div className="panel-head">
            <div>
              <span className="eyebrow">Signal over time</span>
              <h2>Score trend</h2>
            </div>
            <button type="button" className="text-button" onClick={() => onNavigate?.('history')}>
              All history →
            </button>
          </div>
          <div className="trend-panel-body">
            <TrendChart history={history} compact />
          </div>
        </section>

        <section className="panel recent-panel">
          <div className="panel-head">
            <div>
              <span className="eyebrow">Local archive</span>
              <h2>Recent scans</h2>
            </div>
            <button type="button" className="text-button" onClick={() => onNavigate?.('history')}>
              View all →
            </button>
          </div>
          <div className="recent-panel-body">
            <RecentScans history={history} onOpenScan={onOpenScan} />
          </div>
        </section>
      </div>
    </div>
  );
}
