import { useMemo } from 'react';
import { ORIGIN_LABELS, SEVERITY_LABELS } from './constants.js';

const SOURCE_LABELS = {
  linkedin_url: 'LinkedIn URL',
  github_username: 'GitHub username',
  portfolio_url: 'Portfolio URL',
  bio: 'Bio',
  github_profile: 'GitHub profile',
  github_repository: 'GitHub repository',
  github_readme: 'GitHub README',
  portfolio_page: 'Portfolio page',
};

const GITHUB_TYPES = new Set([
  'github_username',
  'github_profile',
  'github_repository',
  'github_readme',
]);
const PORTFOLIO_TYPES = new Set(['portfolio_url', 'portfolio_page']);

function statusKey(status) {
  if (status === 'retrieved') return 'retrieved';
  if (status === 'partial') return 'partial';
  if (status === 'failed') return 'failed';
  if (status === 'submitted') return 'submitted';
  return 'skipped';
}

function sourceStatusLabel(status, { notSubmitted = false } = {}) {
  if (notSubmitted) return 'Not submitted';
  switch (status) {
    case 'retrieved':
      return 'Retrieved';
    case 'partial':
      return 'Partial';
    case 'failed':
      return 'Failed';
    case 'not_retrieved':
      return 'Not retrieved';
    case 'submitted':
      return 'Submitted';
    default:
      return status ? String(status).replace(/_/g, ' ') : 'Unknown';
  }
}

function itemStatusLabel(status) {
  switch (status) {
    case 'retrieved':
      return 'Retrieved';
    case 'submitted':
      return 'Submitted';
    case 'not_retrieved':
      return 'Not retrieved';
    default:
      return status ? String(status).replace(/_/g, ' ') : 'Stored';
  }
}

function formatCapturedAt(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function PublicDataPage({
  evidence = [],
  retrieval = {},
  findings = [],
  acceptedFindings = [],
  onOpenFinding,
  onNavigate,
}) {
  const items = Array.isArray(evidence) ? evidence : [];

  const model = useMemo(() => {
    const safeRetrieval = retrieval && typeof retrieval === 'object' ? retrieval : {};
    const githubItems = items.filter((item) => GITHUB_TYPES.has(item.source_type));
    const portfolioItems = items.filter((item) => PORTFOLIO_TYPES.has(item.source_type));
    const linkedinItems = items.filter((item) => item.source_type === 'linkedin_url');
    const submittedItems = items.filter((item) => item.origin === 'user_supplied');
    const publicItems = items.filter((item) => item.origin === 'retrieved_public');
    const portfolioSubmitted = items.some((item) => item.source_type === 'portfolio_url');

    const linkedin = safeRetrieval.linkedin ?? {
      status: 'not_retrieved',
      detail:
        'LinkedIn restricts automated access; only the submitted URL itself is treated as evidence.',
    };
    const github = safeRetrieval.github ?? {
      status: githubItems.some((item) => item.origin === 'retrieved_public')
        ? 'retrieved'
        : 'not_retrieved',
      detail: 'Public profile, repositories, and READMEs via the official public GitHub API.',
    };
    let portfolio = safeRetrieval.portfolio;
    if (!portfolio) {
      const pageRetrieved = portfolioItems.some((item) => item.source_type === 'portfolio_page');
      portfolio = !portfolioSubmitted
        ? { status: 'not_retrieved', detail: 'No portfolio URL was submitted.' }
        : pageRetrieved
          ? { status: 'retrieved', detail: 'Public portfolio page retrieved.' }
          : { status: 'failed', detail: 'Portfolio page could not be retrieved.' };
    }
    const portfolioNotSubmitted = !portfolioSubmitted && portfolio.status === 'not_retrieved';

    const citationMap = new Map();
    const rejectedMap = new Map();
    acceptedFindings.forEach((finding, index) => {
      const key = finding.source_reference;
      if (!citationMap.has(key)) citationMap.set(key, []);
      citationMap.get(key).push({ finding, index });
    });
    for (const finding of Array.isArray(findings) ? findings : []) {
      if (finding?.status !== 'rejected') continue;
      const key = finding.source_reference;
      rejectedMap.set(key, (rejectedMap.get(key) ?? 0) + 1);
    }

    const citedIds = new Set();
    for (const item of items) {
      for (const citation of citationMap.get(item.source_reference) ?? []) {
        citedIds.add(citation.finding.id);
      }
    }

    const sources = [
      {
        id: 'linkedin',
        kicker: 'Source 01',
        label: 'LinkedIn',
        status: linkedin.status,
        statusLabel: sourceStatusLabel(linkedin.status),
        detail:
          linkedin.detail ||
          'LinkedIn restricts automated access; only the submitted URL itself is treated as evidence.',
        items: linkedinItems,
        note: 'URL only — never scraped',
      },
      {
        id: 'github',
        kicker: 'Source 02',
        label: 'GitHub',
        status: github.status,
        statusLabel: sourceStatusLabel(github.status),
        detail:
          github.detail ||
          'Public profile, repositories, and READMEs via the official public GitHub API.',
        items: githubItems,
        note: 'Profile · repositories · READMEs',
      },
      {
        id: 'portfolio',
        kicker: 'Source 03',
        label: 'Portfolio',
        status: portfolioNotSubmitted ? 'not_requested' : portfolio.status,
        statusLabel: sourceStatusLabel(portfolio.status, { notSubmitted: portfolioNotSubmitted }),
        detail: portfolio.detail || (portfolioSubmitted ? 'Public page text retrieval.' : 'No portfolio URL was submitted.'),
        items: portfolioItems,
        note: 'Public HTML or plain text',
      },
      {
        id: 'submitted',
        kicker: 'Inputs',
        label: 'Submitted inputs',
        status: 'submitted',
        statusLabel: 'Stored',
        detail: 'The four locked fields you supplied are stored as evidence exactly as submitted.',
        items: submittedItems,
        note: 'LinkedIn · GitHub · portfolio · bio',
      },
    ];

    return {
      githubItems,
      portfolioItems,
      submittedItems,
      publicItems,
      sources,
      citationMap,
      rejectedMap,
      citedCount: citedIds.size,
      retrievedItemCount: publicItems.length,
    };
  }, [items, retrieval, findings, acceptedFindings]);

  function renderEvidenceItems(list, emptyMessage) {
    if (list.length === 0) {
      return <p className="evidence-empty">{emptyMessage}</p>;
    }
    return (
      <ul className="evidence-list">
        {list.map((item, index) => {
          const citations = model.citationMap.get(item.source_reference) ?? [];
          const rejectedCount = model.rejectedMap.get(item.source_reference) ?? 0;
          const capturedAt = formatCapturedAt(item.retrieved_at);
          const status = item.retrieval_status || (item.origin === 'user_supplied' ? 'submitted' : 'retrieved');
          return (
            <li key={item.id ?? `${item.source_reference}-${index}`}>
              <article className="evidence-card" data-source-type={item.source_type}>
                <header className="evidence-card-head">
                  <div className="evidence-card-title">
                    <span className={`evidence-status evidence-status-${statusKey(status)}`}>
                      {itemStatusLabel(status)}
                    </span>
                    <span className="evidence-type">
                      {SOURCE_LABELS[item.source_type] ?? item.source_type}
                    </span>
                  </div>
                  <code className="evidence-ref">{item.source_reference}</code>
                </header>

                <h3 className="evidence-label">{item.label}</h3>
                <div className="evidence-meta">
                  <span>{ORIGIN_LABELS[item.origin] ?? item.origin}</span>
                  {capturedAt ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Captured {capturedAt}</span>
                    </>
                  ) : null}
                </div>
                {item.retrieval_detail ? (
                  <p className="evidence-detail">{item.retrieval_detail}</p>
                ) : null}

                <pre className="evidence-content">{item.content || '(No content captured for this entry.)'}</pre>

                <footer className="evidence-card-foot">
                  {citations.length > 0 ? (
                    <div className="evidence-citations">
                      <span className="evidence-cite-label">Cited by</span>
                      {citations.map(({ finding, index: findingIndex }) => (
                        <button
                          key={finding.id}
                          type="button"
                          className="evidence-cite"
                          onClick={() => onOpenFinding?.(finding.id)}
                        >
                          Finding {String(findingIndex + 1).padStart(2, '0')} ·{' '}
                          {SEVERITY_LABELS[finding.severity] ?? 'Moderate'} · view fix →
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className="evidence-uncited">No confirmed finding cites this entry</span>
                  )}
                  {rejectedCount > 0 ? (
                    <span className="evidence-rejected">
                      {rejectedCount} claim{rejectedCount === 1 ? '' : 's'} rejected in the audit trail
                    </span>
                  ) : null}
                </footer>
              </article>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="evidence-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">Evidence catalog</span>
          <h1>Public data</h1>
          <p>
            Everything Obscura collected from your public footprint: the four submitted inputs,
            your public GitHub profile, repositories and READMEs, and your public portfolio page.
            Every confirmed finding must cite one of these entries — open a cited finding to see
            exactly what to fix.
          </p>
        </div>
        <div className="page-heading-actions">
          <button
            type="button"
            className="btn btn-ghost btn-small"
            onClick={() => onNavigate?.('findings')}
          >
            Findings register →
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

      <div className="stat-grid evidence-stats">
        <article className="stat-card">
          <span className="stat-label">Evidence items</span>
          <strong className="stat-value">{items.length}</strong>
          <span className="stat-foot">stored in this assessment</span>
        </article>
        <article className="stat-card">
          <span className="stat-label">Public records</span>
          <strong className="stat-value">{model.retrievedItemCount}</strong>
          <span className="stat-foot">retrieved from your links</span>
        </article>
        <article className="stat-card">
          <span className="stat-label">Submitted inputs</span>
          <strong className="stat-value">{model.submittedItems.length}</strong>
          <span className="stat-foot">locked fields you supplied</span>
        </article>
        <article className="stat-card">
          <span className="stat-label">Cited by findings</span>
          <strong className="stat-value">{model.citedCount}</strong>
          <span className="stat-foot">
            of {acceptedFindings.length} confirmed finding
            {acceptedFindings.length === 1 ? '' : 's'}
          </span>
        </article>
      </div>

      <div className="evidence-source-grid" aria-label="Retrieval status by source">
        {model.sources.map((source) => (
          <article className={`evidence-source-card evidence-source-${source.id}`} key={source.id}>
            <header className="evidence-source-head">
              <div>
                <span className="eyebrow">{source.kicker}</span>
                <h2>{source.label}</h2>
              </div>
              <span className={`evidence-status evidence-status-${statusKey(source.status)}`}>
                {source.statusLabel}
              </span>
            </header>
            <p className="evidence-source-detail">{source.detail}</p>
            <div className="evidence-source-foot">
              <span>
                <strong>{source.items.length}</strong> record{source.items.length === 1 ? '' : 's'}
              </span>
              <span className="evidence-source-note">{source.note}</span>
            </div>
          </article>
        ))}
      </div>

      {items.length === 0 ? (
        <section className="panel evidence-empty-panel">
          <h2>No evidence catalog returned</h2>
          <p>
            This assessment did not include a stored evidence catalog. Run a new scan to collect
            public data from your submitted links, or load the labeled test fixture to explore how
            evidence maps to findings.
          </p>
          <button
            type="button"
            className="btn btn-primary btn-small"
            onClick={() => onNavigate?.('new-scan')}
          >
            Run new scan →
          </button>
        </section>
      ) : (
        <div className="evidence-groups">
          <section className="panel evidence-group" aria-label="Retrieved public records">
            <div className="panel-head">
              <div>
                <span className="eyebrow">Retrieved from your links</span>
                <h2>Public records</h2>
              </div>
              <span className="section-stats">
                <span>
                  <strong>{model.publicItems.length}</strong> item
                  {model.publicItems.length === 1 ? '' : 's'}
                </span>
              </span>
            </div>
            {renderEvidenceItems(
              model.publicItems,
              'No public records were retrieved. Review the source status above and the limitations in the audit trail.',
            )}
          </section>

          <section className="panel evidence-group" aria-label="Submitted inputs">
            <div className="panel-head">
              <div>
                <span className="eyebrow">Stored exactly as submitted</span>
                <h2>Submitted inputs</h2>
              </div>
              <span className="section-stats">
                <span>
                  <strong>{model.submittedItems.length}</strong> item
                  {model.submittedItems.length === 1 ? '' : 's'}
                </span>
              </span>
            </div>
            {renderEvidenceItems(model.submittedItems, 'No submitted inputs were attached to this assessment.')}
          </section>
        </div>
      )}

      <section className="panel evidence-method" aria-label="How collected data becomes a finding">
        <div className="evidence-method-head">
          <span className="eyebrow">From data to fix</span>
          <h2>How your public data becomes a finding</h2>
          <p>
            Obscura only reports what the collected evidence supports, then tells you what to change
            before an attacker can combine the pieces.
          </p>
        </div>
        <ol className="evidence-method-steps">
          <li>
            <span>01</span>
            <strong>Collect</strong>
            <p>
              Only the submitted inputs, public GitHub API data, and the public portfolio page you
              supplied are read. LinkedIn content is never scraped.
            </p>
          </li>
          <li>
            <span>02</span>
            <strong>Analyze</strong>
            <p>
              Three specialist agents review the whole catalog and propose findings that cite one
              exact evidence reference.
            </p>
          </li>
          <li>
            <span>03</span>
            <strong>Audit</strong>
            <p>
              A deterministic gate and independent Auditor verify each claim against its cited
              entry. Rejected claims stay visible in the audit trail.
            </p>
          </li>
          <li>
            <span>04</span>
            <strong>Fix</strong>
            <p>
              Surviving findings carry a concrete recommended fix. Open a cited finding above or the
              Findings page to see what to remove, restrict, or change.
            </p>
          </li>
        </ol>
      </section>
    </div>
  );
}
