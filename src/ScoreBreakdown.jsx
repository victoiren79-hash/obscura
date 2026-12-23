import {
  formatMultiplier,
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

const GAUGE_RADIUS = 58;
const GAUGE_CIRCUMFERENCE = 2 * Math.PI * GAUGE_RADIUS;

export default function ScoreBreakdown({
  displayedScore,
  originalScore,
  originalRawTotal,
  removedContribution,
  simulationActive,
  selectedFinding = null,
  selectedBreakdown = null,
  fixedCount = 0,
  totalCount = 0,
}) {
  const safeDisplayed = Number.isFinite(Number(displayedScore)) ? Number(displayedScore) : 0;
  const safeOriginal = Number.isFinite(Number(originalScore)) ? Number(originalScore) : 0;
  const meterWidth = Math.max(0, Math.min(100, safeDisplayed));
  const originalMarker = Math.max(0, Math.min(100, safeOriginal));
  const tone = scoreTone(safeDisplayed);
  const gaugeArc = (meterWidth / 100) * GAUGE_CIRCUMFERENCE;

  return (
    <section
      className={`score-card score-breakdown risk-panel ${simulationActive ? 'is-simulated' : ''}`}
      aria-label="Exposure rating and deterministic scoring"
      data-testid="score-breakdown"
    >
      <div className="score-main">
        <div className="score-gauge">
          <svg viewBox="0 0 140 140" aria-hidden="true">
            <circle className="gauge-track" cx="70" cy="70" r={GAUGE_RADIUS} />
            <circle
              className={`gauge-progress score-tone-${tone}`}
              cx="70"
              cy="70"
              r={GAUGE_RADIUS}
              style={{ strokeDasharray: `${gaugeArc} ${GAUGE_CIRCUMFERENCE}` }}
            />
          </svg>
          <div className="score-gauge-center">
            <span className="score-value" data-testid="exposure-score">
              {formatScore(safeDisplayed)}
            </span>
            <span className="score-max">/ 100</span>
          </div>
        </div>

        <div className="score-meta">
          <div className="score-head">
            <span className="eyebrow">Exposure rating</span>
            <span className="deterministic-chip">Deterministic</span>
          </div>

          <div className="score-status-row" aria-live="polite">
            {simulationActive ? (
              <>
                <span className="simulated-label" data-testid="fixed-preview-label">
                  Fixed — preview only
                </span>
                <span className="score-original">
                  {fixedCount > 0 && totalCount > 0
                    ? `${fixedCount} of ${totalCount} marked fixed · `
                    : ''}
                  Stored score <strong data-testid="original-score">{formatScore(safeOriginal)}</strong>
                </span>
              </>
            ) : (
              <>
                <span className={`score-band score-band-${tone}`}>{TONE_LABELS[tone]}</span>
                <span className="score-stored-note">Stored assessment</span>
              </>
            )}
          </div>

          <div
            className="score-meter"
            role="meter"
            aria-label="Exposure rating from 0 to 100"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(safeDisplayed * 10) / 10}
          >
            <div
              className={`score-meter-fill score-tone-${tone}`}
              style={{ width: `${meterWidth}%` }}
              data-testid="score-meter-fill"
            />
            {simulationActive ? (
              <span
                className="score-original-marker"
                style={{ left: `${originalMarker}%` }}
                aria-hidden="true"
              />
            ) : null}
          </div>
          <div className="score-meter-ticks" aria-hidden="true">
            <span>0</span>
            <span>25</span>
            <span>50</span>
            <span>75</span>
            <span>100</span>
          </div>
        </div>
      </div>

      <div className="score-formulas">
        <div className="risk-formula-block">
          <span className="formula-label">Model · raw ÷ 750 × 100</span>
          <p className="score-formula" data-testid="score-model-formula">
            {simulationActive ? (
              <>
                ({formatNumber(originalRawTotal)} − {formatNumber(removedContribution)}) ÷ 750 × 100 ={' '}
                <strong>{formatScore(safeDisplayed)}</strong>
              </>
            ) : (
              <>
                {formatNumber(originalRawTotal)} ÷ 750 × 100 = <strong>{formatScore(safeDisplayed)}</strong>
              </>
            )}
          </p>
        </div>

        <div className="risk-formula-block">
          <span className="formula-label">Selected finding</span>
          {selectedFinding && selectedBreakdown ? (
            <p className="score-formula" data-testid="score-selected-formula">
              {selectedBreakdown.evidenceQuality} × {selectedBreakdown.severityWeight} ×{' '}
              {formatMultiplier(selectedBreakdown.multiplier)} ={' '}
              <strong>{formatNumber(selectedBreakdown.stored)}</strong>
            </p>
          ) : (
            <p className="score-formula is-empty">Select a finding to show its math.</p>
          )}
        </div>
      </div>
    </section>
  );
}
