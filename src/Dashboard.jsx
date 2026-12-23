import { useMemo, useEffect, useState } from 'react';
import AuditorPanel from './AuditorPanel.jsx';
import ErrorBoundary from './ErrorBoundary.jsx';
import ExposureGraph from './ExposureGraph.jsx';
import FindingPanel from './FindingPanel.jsx';
import FindingsPage from './FindingsPage.jsx';
import HistoryPage from './HistoryPage.jsx';
import LogoMark from './LogoMark.jsx';
import OverviewPage from './OverviewPage.jsx';
import PublicDataPage from './PublicDataPage.jsx';
import ScoreBreakdown from './ScoreBreakdown.jsx';
import {
  AttackPathLedger,
  EmptyInspector,
  VerdictBrief,
} from './reportParts.jsx';
import {
  AGENT_SHORT_LABELS,
  DEMO_FIXTURE_NOTICE,
} from './constants.js';
import { buildExposureModel } from './exposureModel.js';
import {
  clearHistory,
  deleteScan,
  loadHistory,
} from './scanHistory.js';
import {
  computeWhatIf,
  getAcceptedFindings,
  getContributionBreakdown,
  sumContributions,
} from './scoring.js';
import { APP_VERSION, APP_BUILD } from './version.js';

const PAGE_TITLES = {
  overview: 'Overview',
  map: 'Exposure map',
  data: 'Public data',
  findings: 'Findings',
  paths: 'Attack paths',
  audit: 'Audit trail',
  history: 'Past scans',
};

const NAV_GROUPS = [
  {
    label: 'Workspace',
    items: [
      { id: 'overview', label: 'Overview' },
      { id: 'map', label: 'Exposure map' },
      { id: 'data', label: 'Public data' },
      { id: 'findings', label: 'Findings' },
      { id: 'paths', label: 'Attack paths' },
      { id: 'audit', label: 'Audit trail' },
    ],
  },
  {
    label: 'Archive',
    items: [{ id: 'history', label: 'Past scans' }],
  },
];

function NavIcon({ id }) {
  if (id === 'overview') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="7" height="7" />
        <rect x="14" y="3" width="7" height="7" />
        <rect x="3" y="14" width="7" height="7" />
        <rect x="14" y="14" width="7" height="7" />
      </svg>
    );
  }
  if (id === 'map') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="5" r="2.4" />
        <circle cx="5" cy="19" r="2.4" />
        <circle cx="19" cy="19" r="2.4" />
        <path d="M10.9 7.1 6.1 16.8M13.1 7.1l4.8 9.7M7.5 19h9" />
      </svg>
    );
  }
  if (id === 'data') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <ellipse cx="12" cy="5" rx="7" ry="3" />
        <path d="M5 5v6c0 1.66 3.13 3 7 3s7-1.34 7-3V5" />
        <path d="M5 11v6c0 1.66 3.13 3 7 3s7-1.34 7-3v-6" />
      </svg>
    );
  }
  if (id === 'findings') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="6.5" />
        <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
      </svg>
    );
  }
  if (id === 'paths') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="6" cy="5" r="2.2" />
        <circle cx="18" cy="19" r="2.2" />
        <path d="M6 7.2v4.3a4 4 0 0 0 4 4h6v1.3" />
      </svg>
    );
  }
  if (id === 'history') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1" />
        <path d="M3 4v4h4" />
        <path d="M12 8v4.4l3 1.8" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l7 3v6c0 4.5-3 7.7-7 9-4-1.3-7-4.5-7-9V6z" />
      <path d="M9 12l2 2 4-4" />
    </svg>
  );
}

function PathsPage({ exposureModel, selectedFindingId, onSelectFinding }) {
  return (
    <div className="paths-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">Compound risk</span>
          <h1>Attack paths</h1>
          <p>
            Each path pairs two confirmed findings into something worse than either alone. The
            ×1.5 multiplier is applied deterministically when the pair is confirmed by the
            correlation pass.
          </p>
        </div>
        <div className="page-heading-stats">
          <span>
            <strong>{exposureModel.paths.length}</strong> paths
          </span>
          <span>
            <strong>{exposureModel.correlatedCount}</strong> connected findings
          </span>
          <span>
            <strong>{exposureModel.isolated.length}</strong> isolated
          </span>
        </div>
      </div>

      <section className="panel paths-page-panel" aria-label="Confirmed attack paths">
        <AttackPathLedger
          model={exposureModel}
          selectedFindingId={selectedFindingId}
          onSelectFinding={onSelectFinding}
        />
      </section>
    </div>
  );
}

function AuditPage({ findings, rawCount, acceptedCount }) {
  const rejectedCount = Math.max(0, rawCount - acceptedCount);
  return (
    <div className="audit-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">Independent verification</span>
          <h1>Audit trail</h1>
          <p>
            Nothing is hidden. Every raw finding from all three specialist agents — accepted or
            rejected — with the exact reason it survived or was removed.
          </p>
        </div>
        <div className="page-heading-stats">
          <span>
            <strong>{rawCount}</strong> raw
          </span>
          <span>
            <strong>{acceptedCount}</strong> confirmed
          </span>
          <span>
            <strong>{rejectedCount}</strong> rejected
          </span>
        </div>
      </div>

      <section className="panel audit-panel-wrap" aria-label="Audit ledger">
        <AuditorPanel
          findings={findings}
          rawCount={rawCount}
          acceptedCount={acceptedCount}
          initialExpanded
        />
      </section>
    </div>
  );
}

export default function Dashboard({
  analysisResult,
  initialPage = 'map',
  selectedFindingId,
  onSelectFinding,
  onClearSelection,
  fixedFindingIds,
  onToggleFixed,
  onToggleAllFixed,
  onNewAssessment,
  onOpenSavedScan,
}) {
  const [activePage, setActivePage] = useState(initialPage);
  const [history, setHistory] = useState(() => loadHistory());

  const findings = Array.isArray(analysisResult.findings) ? analysisResult.findings : [];
  const correlations = Array.isArray(analysisResult.correlations) ? analysisResult.correlations : [];
  const evidence = Array.isArray(analysisResult.evidence) ? analysisResult.evidence : [];
  const meta = analysisResult.analysis_meta ?? {};
  const testFixture = Boolean(analysisResult.is_test_fixture || meta.test_fixture);
  const partial = Boolean(meta.partial) && !testFixture;
  const limitations = Array.isArray(meta.limitations) ? meta.limitations : [];

  const acceptedFindings = useMemo(() => getAcceptedFindings(findings), [findings]);
  const exposureModel = useMemo(
    () => buildExposureModel(findings, correlations),
    [findings, correlations],
  );
  const rawCount = Number.isFinite(Number(analysisResult.raw_count))
    ? Number(analysisResult.raw_count)
    : findings.length;
  const acceptedCount = Number.isFinite(Number(analysisResult.accepted_count))
    ? Number(analysisResult.accepted_count)
    : acceptedFindings.length;

  const fallbackRawTotal = useMemo(
    () => sumContributions(acceptedFindings),
    [acceptedFindings],
  );
  const rawTotal = Number.isFinite(Number(analysisResult.raw_total))
    ? Number(analysisResult.raw_total)
    : fallbackRawTotal;

  const whatIf = useMemo(
    () => computeWhatIf(rawTotal, acceptedFindings, fixedFindingIds),
    [rawTotal, acceptedFindings, fixedFindingIds],
  );

  const fixedCount = acceptedFindings.reduce(
    (count, finding) => count + (fixedFindingIds?.has?.(finding.id) ? 1 : 0),
    0,
  );
  const allFixed = acceptedFindings.length > 0 && fixedCount === acceptedFindings.length;

  const selectedFinding =
    acceptedFindings.find((finding) => finding.id === selectedFindingId) ?? null;
  const selectedIndex = selectedFinding
    ? acceptedFindings.findIndex((finding) => finding.id === selectedFinding.id)
    : -1;
  const selectedBreakdown = selectedFinding
    ? getContributionBreakdown(selectedFinding, correlations)
    : null;
  const selectedEvidence =
    selectedFinding && typeof selectedFinding.source_reference === 'string'
      ? evidence.find(
          (item) => item && item.source_reference === selectedFinding.source_reference,
        ) ?? null
      : null;
  const selectedFixed = selectedFinding
    ? fixedFindingIds?.has?.(selectedFinding.id) ?? false
    : false;

  const displayedScore = whatIf.simulationActive ? whatIf.simulatedScore : whatIf.originalScore;

  // When the selection changes on the map page, bring the dossier to the top of
  // the intel pane without moving the map or the window.
  useEffect(() => {
    if (!selectedFindingId || typeof document === 'undefined') return;
    const scroller = document.querySelector('.intel-scroll');
    const panel = document.querySelector('.inspector-panel');
    if (scroller && panel && scroller.scrollHeight > scroller.clientHeight + 4) {
      scroller.scrollTop = panel.offsetTop;
    }
    const slot = document.querySelector('.dossier-slot');
    if (slot) slot.scrollTop = 0;
  }, [selectedFindingId, activePage]);

  useEffect(() => {
    if (activePage === 'history' && typeof window !== 'undefined') {
      setHistory(loadHistory());
    }
  }, [activePage]);

  function handleNavigate(pageId) {
    if (pageId === 'new-scan') {
      onNewAssessment?.();
      return;
    }
    setActivePage(pageId);
    if (typeof window !== 'undefined' && window.scrollY > 0) window.scrollTo(0, 0);
  }

  function handleOpenScan(entry) {
    if (!entry) return;
    onOpenSavedScan?.(entry);
    setActivePage('overview');
  }

  function handleDeleteScan(id) {
    deleteScan(id);
    setHistory(loadHistory());
  }

  function handleClearHistory() {
    clearHistory();
    setHistory([]);
  }

  function handleOpenFinding(findingId) {
    if (!findingId) return;
    onSelectFinding?.(findingId);
    setActivePage('findings');
  }

  const pageTitle = PAGE_TITLES[activePage] ?? 'Overview';

  const footer = (
    <footer className="console-foot">
      <span>Deterministic risk model — reference maximum 750 · no model-generated scores</span>
      <span>
        {Object.values(AGENT_SHORT_LABELS).length} specialist lenses · independent Auditor ·{' '}
        {testFixture ? DEMO_FIXTURE_NOTICE.split('.')[0] : 'evidence-cited findings'}
      </span>
      <span className="console-foot-version">v{APP_VERSION} · {APP_BUILD}</span>
    </footer>
  );

  return (
    <div className="cockpit" data-testid="dashboard">
      <aside className="cockpit-side" aria-label="Console navigation">
        <div className="side-brand">
          <span className="side-mark">
            <LogoMark size={22} />
          </span>
          <div className="side-brand-text">
            <strong>Obscura</strong>
            <span>Exposure console</span>
          </div>
        </div>

        <button type="button" className="side-new" onClick={onNewAssessment}>
          <span aria-hidden="true">+</span> New scan
        </button>

        {NAV_GROUPS.map((group) => (
          <div className="side-group" key={group.label}>
            <div className="side-label">{group.label}</div>
            <nav className="side-nav" aria-label={group.label}>
              {group.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`side-link ${activePage === item.id ? 'is-active' : ''}`}
                  onClick={() => handleNavigate(item.id)}
                  aria-current={activePage === item.id ? 'page' : undefined}
                >
                  <NavIcon id={item.id} />
                  <span className="side-link-label">{item.label}</span>
                  {item.id === 'data' ? (
                    <span className="side-badge">{evidence.length}</span>
                  ) : null}
                  {item.id === 'findings' ? (
                    <span className="side-badge">{acceptedCount}</span>
                  ) : null}
                  {item.id === 'paths' ? (
                    <span className="side-badge">{exposureModel.paths.length}</span>
                  ) : null}
                  {item.id === 'history' && history.length > 0 ? (
                    <span className="side-badge">{history.length}</span>
                  ) : null}
                </button>
              ))}
            </nav>
          </div>
        ))}

        <div className="side-live">
          <span className="side-live-dot" aria-hidden="true" />
          <div>
            <strong>Live session</strong>
            <span>Anonymous · saved locally</span>
          </div>
        </div>

        <div className="side-foot">
          <span className="version-chip" data-testid="app-version" title={`Build ${APP_BUILD}`}>
            v{APP_VERSION}
          </span>
          <span className="side-build">Build {APP_BUILD}</span>
        </div>
      </aside>

      <div className="cockpit-body">
        <header className="cockpit-top">
          <div className="top-id">
            <span className="top-mark">
              <LogoMark size={19} />
            </span>
            <div className="top-titles">
              <span className="eyebrow">Exposure console / {pageTitle}</span>
              <h1 className="top-title">{pageTitle}</h1>
            </div>
          </div>

          <div className="top-actions">
            <span className="version-chip version-chip-top" title={`Build ${APP_BUILD}`}>
              v{APP_VERSION}
            </span>
            {testFixture ? <span className="fixture-chip">Test fixture</span> : null}
            <button
              type="button"
              className="btn btn-ghost btn-header"
              onClick={onNewAssessment}
              data-testid="new-assessment"
            >
              New assessment
            </button>
          </div>
        </header>

        <nav className="mobile-nav" aria-label="Console pages">
          {NAV_GROUPS.flatMap((group) => group.items).map((item) => (
            <button
              key={item.id}
              type="button"
              className={`mobile-nav-link ${activePage === item.id ? 'is-active' : ''}`}
              onClick={() => handleNavigate(item.id)}
              aria-current={activePage === item.id ? 'page' : undefined}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="cockpit-content">
          {testFixture ? (
            <div className="banner banner-fixture" role="status" data-testid="fixture-banner">
              <span className="banner-tag">Test fixture</span>
              <p>
                <strong>Demo data — not a live analysis.</strong> Fictional developer: Maya Chen at
                the fictional company Northstar Robotics. No live retrieval, LLM calls, or database
                writes occurred.
              </p>
            </div>
          ) : null}

          {partial ? (
            <div className="banner banner-partial" role="alert" data-testid="partial-banner">
              <span className="banner-tag">Partial</span>
              <div>
                <p>
                  <strong>This analysis is partial.</strong> At least one pipeline stage or retrieval
                  did not complete. Review these limitations before relying on the result:
                </p>
                <ul>
                  {limitations.map((limitation) => (
                    <li key={limitation}>{limitation}</li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}

          {activePage === 'map' ? (
            <div className="cockpit-grid">
              <main className="stage-col">
                <section className="panel map-panel" id="map" aria-labelledby="map-title">
                  <div className="panel-head">
                    <div>
                      <span className="eyebrow">Live exposure map</span>
                      <h2 id="map-title">Attack surface</h2>
                    </div>
                    <div className="map-head-actions">
                      <div className="section-stats" aria-label="Map summary">
                        <span>
                          <strong>{acceptedFindings.length}</strong> markers
                        </span>
                        <span>
                          <strong>{correlations.length}</strong> link{correlations.length === 1 ? '' : 's'}
                        </span>
                        <span>
                          <strong>{exposureModel.paths.length}</strong> path
                          {exposureModel.paths.length === 1 ? '' : 's'}
                        </span>
                      </div>
                      {acceptedFindings.length > 0 ? (
                        <button
                          type="button"
                          className={`btn btn-ghost btn-small fix-all-button ${
                            allFixed ? 'is-active' : ''
                          }`}
                          onClick={onToggleAllFixed}
                          aria-pressed={allFixed}
                          data-testid="fix-all-issues"
                        >
                          {allFixed ? 'Clear all fixed' : 'Fix all issues'}
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <div className="graph-stage">
                    <ExposureGraph
                      findings={acceptedFindings}
                      correlations={correlations}
                      selectedFindingId={selectedFindingId}
                      onSelectFinding={onSelectFinding}
                      fixedFindingIds={fixedFindingIds}
                    />
                  </div>
                </section>

                <section className="panel audit-panel-wrap" id="audit" aria-label="Audit ledger">
                  <AuditorPanel
                    findings={findings}
                    rawCount={rawCount}
                    acceptedCount={acceptedCount}
                  />
                </section>

                {limitations.length > 0 ? (
                  <details className="limitations-note" data-testid="limitations-note">
                    <summary>
                      Scope &amp; limitations <span>({limitations.length})</span>
                    </summary>
                    <ul>
                      {limitations.map((limitation) => (
                        <li key={limitation}>{limitation}</li>
                      ))}
                    </ul>
                  </details>
                ) : null}

                {footer}
              </main>

              <aside className="intel-col" aria-label="Score and inspector">
                <div className="score-dock" id="score">
                  <ScoreBreakdown
                    displayedScore={displayedScore}
                    originalScore={whatIf.originalScore}
                    originalRawTotal={whatIf.originalRawTotal}
                    removedContribution={whatIf.removedContribution}
                    simulationActive={whatIf.simulationActive}
                    selectedFinding={selectedFinding}
                    selectedBreakdown={selectedBreakdown}
                    fixedCount={fixedCount}
                    totalCount={acceptedFindings.length}
                  />
                </div>

                <div className="intel-scroll">
                  <section
                    className="panel inspector-panel dossier-section"
                    id="dossier"
                    aria-labelledby="dossier-title"
                  >
                    <div className="panel-head inspector-head">
                      <div>
                        <span className="eyebrow">Inspector</span>
                        <h2 id="dossier-title">Finding dossier</h2>
                      </div>
                      <span className="inspector-state">
                        {selectedFinding
                          ? `Finding ${String(selectedIndex + 1).padStart(2, '0')}`
                          : 'Awaiting selection'}
                      </span>
                    </div>
                    <div className="dossier-slot">
                      {selectedFinding ? (
                        <ErrorBoundary
                          key={selectedFinding.id}
                          fallback={
                            <div className="finding-error" role="alert" data-testid="finding-error">
                              <strong>This finding could not be displayed.</strong>
                              <p>
                                The rest of the assessment is still available. Select another
                                finding or return to the register.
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
                        <EmptyInspector
                          entries={exposureModel.entries}
                          selectedFindingId={selectedFindingId}
                          onSelectFinding={onSelectFinding}
                        />
                      )}
                    </div>
                  </section>
                </div>
              </aside>
            </div>
          ) : (
            <div className="page-scroll" key={activePage}>
              {activePage === 'overview' ? (
                <OverviewPage
                  exposureModel={exposureModel}
                  acceptedCount={acceptedCount}
                  rawCount={rawCount}
                  whatIf={whatIf}
                  displayedScore={displayedScore}
                  selectedFinding={selectedFinding}
                  selectedBreakdown={selectedBreakdown}
                  history={history}
                  evidenceCount={evidence.length}
                  fixedCount={fixedCount}
                  totalCount={acceptedFindings.length}
                  onOpenScan={handleOpenScan}
                  onNavigate={handleNavigate}
                />
              ) : null}

              {activePage === 'data' ? (
                <PublicDataPage
                  evidence={evidence}
                  retrieval={meta.retrieval}
                  findings={findings}
                  acceptedFindings={acceptedFindings}
                  onOpenFinding={handleOpenFinding}
                  onNavigate={handleNavigate}
                />
              ) : null}

              {activePage === 'findings' ? (
                <FindingsPage
                  acceptedFindings={acceptedFindings}
                  correlations={correlations}
                  selectedFindingId={selectedFindingId}
                  selectedFinding={selectedFinding}
                  selectedIndex={selectedIndex}
                  selectedEvidence={selectedEvidence}
                  selectedFixed={selectedFixed}
                  allFixed={allFixed}
                  onSelectFinding={onSelectFinding}
                  onClearSelection={onClearSelection}
                  onToggleFixed={onToggleFixed}
                  onToggleAllFixed={onToggleAllFixed}
                />
              ) : null}

              {activePage === 'paths' ? (
                <PathsPage
                  exposureModel={exposureModel}
                  selectedFindingId={selectedFindingId}
                  onSelectFinding={onSelectFinding}
                />
              ) : null}

              {activePage === 'audit' ? (
                <AuditPage
                  findings={findings}
                  rawCount={rawCount}
                  acceptedCount={acceptedCount}
                />
              ) : null}

              {activePage === 'history' ? (
                <HistoryPage
                  history={history}
                  onOpenScan={handleOpenScan}
                  onDeleteScan={handleDeleteScan}
                  onClearHistory={handleClearHistory}
                  onNavigate={handleNavigate}
                />
              ) : null}

              {footer}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
