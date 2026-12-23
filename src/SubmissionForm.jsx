import { useEffect, useState } from 'react';
import { analyzeFootprint, loadDemoFixture } from './api.jsx';
import { isSupabaseConfigured } from './supabaseClient.jsx';
import LogoMark from './LogoMark.jsx';
import { APP_VERSION, APP_BUILD } from './version.js';

const STATUS_SEQUENCE = [
  'Analyzing identity signals…',
  'Analyzing social engineering risk…',
  'Analyzing technical exposure…',
  'Auditing findings…',
];

const INITIAL_VALUES = {
  linkedin_url: '',
  github_username: '',
  portfolio_url: '',
  bio: '',
};

function validateForm(values) {
  const errors = [];
  const linkedin = values.linkedin_url.trim();
  if (!linkedin) {
    errors.push('LinkedIn URL is required.');
  } else {
    try {
      const url = new URL(linkedin);
      if (!['http:', 'https:'].includes(url.protocol)) {
        errors.push('LinkedIn URL must use http or https.');
      } else if (!/(^|\.)linkedin\.com$/i.test(url.hostname)) {
        errors.push('LinkedIn URL must point to linkedin.com.');
      }
    } catch {
      errors.push('LinkedIn URL must be a valid URL.');
    }
  }
  if (!values.github_username.trim()) {
    errors.push('GitHub username is required.');
  }
  const portfolio = values.portfolio_url.trim();
  if (portfolio) {
    try {
      const url = new URL(portfolio);
      if (!['http:', 'https:'].includes(url.protocol)) {
        errors.push('Portfolio URL must use http or https.');
      }
    } catch {
      errors.push('Portfolio URL must be a valid URL including http:// or https://.');
    }
  }
  if (values.bio.length > 2000) {
    errors.push('Bio must be at most 2000 characters.');
  }
  return errors;
}

const STAGE_LABELS = ['Identity', 'Social eng.', 'Technical', 'Audit'];

export default function SubmissionForm({ onAnalysisComplete, history = [], onOpenHistory }) {
  const [values, setValues] = useState(INITIAL_VALUES);
  const [submitting, setSubmitting] = useState(false);
  const [statusIndex, setStatusIndex] = useState(0);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!submitting) return undefined;
    const timer = setInterval(() => {
      setStatusIndex((index) => (index + 1) % STATUS_SEQUENCE.length);
    }, 1500);
    return () => clearInterval(timer);
  }, [submitting]);

  function handleChange(event) {
    const { name, value } = event.target;
    setValues((previous) => ({ ...previous, [name]: value }));
    if (error) setError(null);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;

    const validationErrors = validateForm(values);
    if (validationErrors.length > 0) {
      setError(validationErrors.join(' '));
      return;
    }

    setError(null);
    setStatusIndex(0);
    setSubmitting(true);

    try {
      const result = await analyzeFootprint({
        linkedin_url: values.linkedin_url.trim(),
        github_username: values.github_username.trim(),
        portfolio_url: values.portfolio_url.trim() || null,
        bio: values.bio.trim() || null,
      });
      onAnalysisComplete(result);
    } catch (caught) {
      setError(caught instanceof Error && caught.message ? caught.message : 'Analysis failed. Please try again.');
      setSubmitting(false);
      setStatusIndex(0);
    }
  }

  function handleDemoFixture() {
    if (submitting) return;
    setError(null);
    onAnalysisComplete(loadDemoFixture());
  }

  const currentStatus = STATUS_SEQUENCE[statusIndex];

  return (
    <div className="boot-shell">
      <div className="boot-scope" aria-hidden="true" />
      <div className="boot-aurora" aria-hidden="true" />

      <header className="boot-nav">
        <div className="boot-brand">
          <span className="boot-mark">
            <LogoMark size={21} />
          </span>
          <span className="boot-name">Obscura</span>
          <span className="boot-divider" aria-hidden="true" />
          <span className="boot-tag">Exposure intelligence</span>
        </div>
        <div className="boot-nav-right">
          <span className="boot-status">
            <span className="boot-status-dot" aria-hidden="true" />
            Self-submitted only
          </span>
          {history.length > 0 ? (
            <button
              type="button"
              className="boot-history"
              onClick={onOpenHistory}
              data-testid="open-past-scans"
              title={`Open ${history.length} saved scan${history.length === 1 ? '' : 's'}`}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1" />
                <path d="M3 4v4h4" />
                <path d="M12 8v4.4l3 1.8" />
              </svg>
              <span className="boot-history-label">Past scans</span>
              <span className="boot-history-count">{history.length}</span>
            </button>
          ) : null}
          <span className="version-chip" data-testid="app-version" title={`Build ${APP_BUILD}`}>
            v{APP_VERSION} · {APP_BUILD}
          </span>
        </div>
      </header>

      <main className="boot-main">
        <section className="boot-hero" aria-label="About Obscura">
          <span className="boot-kicker">
            <span className="boot-kicker-dot" aria-hidden="true" />
            AI exposure intelligence
          </span>
          <h1 className="boot-title">
            Your footprint <span className="boot-title-accent">tells a story.</span>
          </h1>
          <p className="boot-tail">We map how it can be used against you.</p>
          <p className="boot-lede">
            Submit four public details. Obscura audits every claim, links related exposures into
            attack paths, and scores what survives — deterministically.
          </p>
        </section>

        <section className="scanner" aria-labelledby="form-tagline">
          <div className="scanner-bar">
            <span className="scanner-id">
              <span className="scanner-led" aria-hidden="true" />
              Exposure scan <span className="scanner-slash">/</span> OB-01
            </span>
            <span className="scanner-meta">
              <span>TLS</span>
              <span>4 inputs</span>
              <span>No scraping</span>
            </span>
          </div>

          <div className="scanner-body">
            <div className="scanner-intro">
              <h2 id="form-tagline">See what your footprint reveals.</h2>
              <p>
                Every surviving claim cites its source, shows its contribution, and appears on the
                map.
              </p>
            </div>

            {error ? (
              <div className="form-error" role="alert" data-testid="form-error">
                <span className="form-error-label">Analysis could not start</span>
                <p>{error}</p>
              </div>
            ) : null}

            <form className="scanner-form" onSubmit={handleSubmit} noValidate>
              <div className="scanner-grid">
                <div className="field">
                  <div className="field-head">
                    <label htmlFor="linkedin_url">LinkedIn URL</label>
                    <span className="field-req">Required</span>
                  </div>
                  <input
                    id="linkedin_url"
                    name="linkedin_url"
                    type="url"
                    inputMode="url"
                    autoComplete="url"
                    spellCheck="false"
                    placeholder="https://www.linkedin.com/in/your-profile"
                    value={values.linkedin_url}
                    onChange={handleChange}
                    disabled={submitting}
                    required
                  />
                  <p className="field-hint">Only the URL is used as evidence; the page is not scraped.</p>
                </div>

                <div className="field">
                  <div className="field-head">
                    <label htmlFor="github_username">GitHub username</label>
                    <span className="field-req">Required</span>
                  </div>
                  <div className="input-prefix-wrap">
                    <span className="input-prefix" aria-hidden="true">github.com/</span>
                    <input
                      id="github_username"
                      name="github_username"
                      type="text"
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck="false"
                      placeholder="your-handle"
                      value={values.github_username}
                      onChange={handleChange}
                      disabled={submitting}
                      required
                    />
                  </div>
                  <p className="field-hint">Public profile, repositories, and READMEs via the official API.</p>
                </div>

                <div className="field">
                  <div className="field-head">
                    <label htmlFor="portfolio_url">Portfolio URL</label>
                    <span className="field-req field-optional">Optional</span>
                  </div>
                  <input
                    id="portfolio_url"
                    name="portfolio_url"
                    type="url"
                    inputMode="url"
                    autoComplete="url"
                    spellCheck="false"
                    placeholder="https://your-site.example"
                    value={values.portfolio_url}
                    onChange={handleChange}
                    disabled={submitting}
                  />
                  <p className="field-hint">Public HTML or plain text only. Private and internal addresses are blocked.</p>
                </div>

                <div className="field">
                  <div className="field-head">
                    <label htmlFor="bio">Bio</label>
                    <span className="field-req field-optional">Optional · {values.bio.length}/2000</span>
                  </div>
                  <textarea
                    id="bio"
                    name="bio"
                    rows={3}
                    maxLength={2000}
                    placeholder="Paste the bio you use publicly — role, employer, projects, links."
                    value={values.bio}
                    onChange={handleChange}
                    disabled={submitting}
                  />
                </div>
              </div>

              <div className="scanner-actions">
                <button
                  type="submit"
                  className={`btn btn-primary submit-btn ${submitting ? 'is-loading' : ''}`}
                  disabled={submitting}
                  data-testid="submit-assessment"
                >
                  {submitting ? (
                    <>
                      <span className="spinner" aria-hidden="true" />
                      <span data-testid="processing-status">{currentStatus}</span>
                    </>
                  ) : (
                    <>
                      <span>Reveal my exposure</span>
                      <span className="btn-arrow" aria-hidden="true">→</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  className="btn btn-ghost fixture-btn"
                  onClick={handleDemoFixture}
                  disabled={submitting}
                  data-testid="load-fixture"
                >
                  Load labeled test fixture
                </button>
              </div>

              {submitting ? (
                <div className="processing-block" aria-live="polite">
                  <ol className="stage-rail" aria-hidden="true">
                    {STATUS_SEQUENCE.map((label, index) => (
                      <li
                        key={label}
                        className={`stage-pip ${index === statusIndex ? 'is-active' : ''} ${
                          index < statusIndex ? 'is-done' : ''
                        }`}
                      >
                        <span>{String(index + 1).padStart(2, '0')}</span>
                        {STAGE_LABELS[index]}
                      </li>
                    ))}
                  </ol>
                  <p className="form-progress-note">
                    Running all four stages server-side. Nothing is marked complete until the
                    pipeline responds.
                  </p>
                </div>
              ) : null}
            </form>

            {!isSupabaseConfigured ? (
              <p className="config-note" data-testid="config-note">
                Live backend is not configured in this build. Add <code>VITE_SUPABASE_URL</code> and{' '}
                <code>VITE_SUPABASE_ANON_KEY</code> to enable live analysis, or explore the labeled
                test fixture above.
              </p>
            ) : null}

            <p className="fixture-caption">
              Only submit your own public footprint or one you are authorized to assess. The test
              fixture is deterministic demo data for a fictional developer, always labeled as test
              data and never mixed into a live assessment.
            </p>
          </div>
        </section>

        <section className="boot-rail" aria-label="How Obscura builds the exposure map">
          <ol className="boot-rail-steps">
            <li>
              <span className="boot-rail-num">01</span>
              <strong>Public signal</strong>
              <em>Evidence</em>
            </li>
            <li>
              <span className="boot-rail-num">02</span>
              <strong>Cross-source link</strong>
              <em>×1.5 weight</em>
            </li>
            <li>
              <span className="boot-rail-num">03</span>
              <strong>Attack path</strong>
              <em>Compound risk</em>
            </li>
            <li>
              <span className="boot-rail-num">04</span>
              <strong>Audit &amp; score</strong>
              <em>Deterministic</em>
            </li>
          </ol>
          <div className="boot-facts" aria-label="Assessment safeguards">
            <span><strong>03 + 01</strong> specialist agents + Auditor</span>
            <span><strong>04</strong> inputs</span>
            <span><strong>750</strong> reference max</span>
            <span><strong>00</strong> accounts or breach lookups</span>
          </div>
        </section>
      </main>

      <footer className="boot-foot">
        <span className="boot-foot-scope">Scope</span>
        <span>Own or authorized footprint only</span>
        <span>Self-submitted data only</span>
        <span>No accounts</span>
        <span>No breach lookups</span>
        <span>No continuous monitoring</span>
        <span className="boot-foot-version">Build {APP_VERSION} · {APP_BUILD}</span>
      </footer>
    </div>
  );
}
