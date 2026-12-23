import { test, expect } from '@playwright/test';
import * as THREE from 'three';
import { buildDemoFixture } from '../src/demoFixture.js';
import {
  MAP_CAMERA_FOV,
  MAP_INITIAL_VIEW,
  buildExposureMapModel,
} from '../src/graphLayout.js';
import { getAcceptedFindings } from '../src/scoring.js';

const LINKEDIN_LIMITATION =
  'LinkedIn page content was not retrieved because LinkedIn restricts automated access; the analysis relies only on the submitted LinkedIn URL, not on profile contents.';

function trackErrors(page) {
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

function cleanFixtureText(value) {
  return String(value)
    .replace(/ \(fixture\)/g, '')
    .replace(/fictional fixture data/g, 'public source data')
    .replace(/Fixture note: /g, '')
    .replace(/Test fixture: /g, '');
}

function makeLivePayload(overrides = {}) {
  const data = buildDemoFixture();
  data.is_test_fixture = false;
  data.submission_id = '00000000-0000-4000-8000-0000000000aa';
  data.evidence = data.evidence.map((item) => ({
    ...item,
    label: cleanFixtureText(item.label),
    content: cleanFixtureText(item.content),
    retrieval_detail: item.retrieval_detail ? cleanFixtureText(item.retrieval_detail) : null,
  }));
  data.findings = data.findings.map((finding) => ({
    ...finding,
    submission_id: data.submission_id,
  }));
  data.analysis_meta = {
    ...data.analysis_meta,
    test_fixture: false,
    limitations: [LINKEDIN_LIMITATION],
    ...(overrides.analysis_meta ?? {}),
  };
  return data;
}

async function mockAnalyzeRoute(page, { status = 200, payload, delayMs = 0, onRequest } = {}) {
  await page.route('**/functions/v1/analyze-footprint', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': '*',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
        },
      });
      return;
    }
    if (onRequest) onRequest(request);
    if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    await route.fulfill({
      status,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify(payload),
    });
  });
}

function normalize(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}

function projectMapPoint(rect, point) {
  const camera = new THREE.PerspectiveCamera(MAP_CAMERA_FOV, rect.width / rect.height, 0.1, 140);
  camera.position.set(
    0,
    0,
    MAP_INITIAL_VIEW.distance * Math.max(1, 1 / camera.aspect),
  );
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  const worldRotation = new THREE.Matrix4().makeRotationFromEuler(
    new THREE.Euler(MAP_INITIAL_VIEW.rotateX, MAP_INITIAL_VIEW.rotateY, 0),
  );
  const projected = new THREE.Vector3(point.x, point.y, point.z)
    .applyMatrix4(worldRotation)
    .project(camera);
  return {
    x: rect.x + (projected.x * 0.5 + 0.5) * rect.width,
    y: rect.y + (-projected.y * 0.5 + 0.5) * rect.height,
  };
}

function attackPathMidpoint(model, path) {
  const a = model.nodes.find((node) => node.id === path.aId);
  const b = model.nodes.find((node) => node.id === path.bId);
  const start = new THREE.Vector3(a.position.x, a.position.y, a.position.z);
  const end = new THREE.Vector3(b.position.x, b.position.y, b.position.z);
  const control = start.clone().add(end).multiplyScalar(0.5);
  control.setLength(control.length() + 3);
  control.y += 1.4;
  return new THREE.QuadraticBezierCurve3(start, control, end).getPoint(0.5);
}

async function graphGeometry(page) {
  const rect = await page.locator('canvas').boundingBox();
  if (!rect) throw new Error('Graph canvas has no bounding box.');
  const fixture = buildDemoFixture();
  const model = buildExposureMapModel(
    getAcceptedFindings(fixture.findings),
    fixture.correlations,
  );
  const points = model.nodes.map((node) => projectMapPoint(rect, node.position));
  const paths = model.paths.map((path) => ({
    ...path,
    midpoint: projectMapPoint(rect, attackPathMidpoint(model, path)),
  }));
  return { rect, model, points, paths };
}

async function openFixtureDashboard(page) {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByTestId('load-fixture').click();
  await expect(page.getByTestId('dashboard')).toBeVisible();
  await page.waitForTimeout(500);
}

async function fillValidForm(page) {
  await page.getByLabel('LinkedIn URL').fill('https://www.linkedin.com/in/maya-demo');
  await page.getByLabel('GitHub username').fill('maya-demo');
  await page.getByLabel('Portfolio URL').fill('https://maya.example/');
  await page.getByLabel('Bio').fill('Platform engineer at Northstar Robotics.');
}

// ---------------------------------------------------------------------------
// Landing form behavior
// ---------------------------------------------------------------------------

test.describe('footprint submission form', () => {
  test('locks the four inputs, validates inline, and shows clear errors', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/', { waitUntil: 'networkidle' });

    await expect(page).toHaveTitle('Obscura');
    await expect(page.locator('h1')).toContainText('Your footprint tells a story.');
    await expect(page.getByRole('heading', { name: 'See what your footprint reveals.' })).toBeVisible();

    // Exactly four inputs: three inputs (LinkedIn, GitHub, portfolio) + one textarea.
    await expect(page.locator('form input, form textarea')).toHaveCount(4);
    await expect(page.getByLabel('LinkedIn URL')).toBeVisible();
    await expect(page.getByLabel('GitHub username')).toBeVisible();
    await expect(page.getByLabel('Portfolio URL')).toBeVisible();
    await expect(page.getByLabel('Bio')).toBeVisible();
    await expect(page.getByLabel('LinkedIn URL')).toHaveAttribute('required', '');
    await expect(page.getByLabel('GitHub username')).toHaveAttribute('required', '');
    await expect(page.getByLabel('Portfolio URL')).not.toHaveAttribute('required', '');
    await expect(page.getByLabel('Bio')).not.toHaveAttribute('required', '');
    // Only the locked fields exist — no email, breach, or social-network input.
    expect(await page.locator('form input, form textarea').evaluateAll((els) =>
      els.map((el) => el.name),
    )).toEqual(['linkedin_url', 'github_username', 'portfolio_url', 'bio']);

    await page.getByTestId('submit-assessment').click();
    const formError = page.getByTestId('form-error');
    await expect(formError).toBeVisible();
    await expect(formError).toContainText('LinkedIn URL is required.');
    await expect(formError).toContainText('GitHub username is required.');

    await page.getByLabel('LinkedIn URL').fill('https://evil.example/in/maya-demo');
    await page.getByLabel('GitHub username').fill('maya-demo');
    await page.getByTestId('submit-assessment').click();
    await expect(formError).toContainText('LinkedIn URL must point to linkedin.com.');
    await expect(formError).not.toContainText('GitHub username is required.');

    await page.getByLabel('Portfolio URL').fill('not a url');
    await page.getByLabel('LinkedIn URL').fill('https://www.linkedin.com/in/maya-demo');
    await page.getByTestId('submit-assessment').click();
    await expect(formError).toContainText('Portfolio URL must be a valid URL');

    // Editing clears the inline error instead of leaving stale feedback.
    await page.getByLabel('Portfolio URL').fill('');
    await expect(formError).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('submits the live form, rotates honest processing stages, and renders the real response contract', async ({ page }) => {
    const errors = trackErrors(page);
    let capturedBody = null;
    let capturedHeaders = null;
    const payload = makeLivePayload();

    await mockAnalyzeRoute(page, {
      delayMs: 5600,
      payload,
      onRequest: (request) => {
        capturedBody = request.postDataJSON();
        capturedHeaders = request.headers();
      },
    });

    await page.goto('/', { waitUntil: 'networkidle' });
    // Fake public Supabase config enables the live form path, so no unconfigured notice shows.
    await expect(page.getByTestId('config-note')).toHaveCount(0);

    await fillValidForm(page);
    await page.getByTestId('submit-assessment').click();

    const status = page.getByTestId('processing-status');
    await expect(status).toHaveText('Analyzing identity signals…');
    await expect(page.getByTestId('submit-assessment')).toBeDisabled();
    await expect(status).toHaveText('Analyzing social engineering risk…', { timeout: 3000 });
    await expect(status).toHaveText('Analyzing technical exposure…', { timeout: 3000 });
    await expect(status).toHaveText('Auditing findings…', { timeout: 3000 });

    await expect(page.getByTestId('dashboard')).toBeVisible({ timeout: 10_000 });

    expect(capturedBody).toEqual({
      linkedin_url: 'https://www.linkedin.com/in/maya-demo',
      github_username: 'maya-demo',
      portfolio_url: 'https://maya.example/',
      bio: 'Platform engineer at Northstar Robotics.',
    });
    expect(capturedHeaders.apikey).toBe('test-anon-key-not-a-secret');
    expect(JSON.stringify(capturedHeaders)).not.toContain('service_role');

    // Live data never gets a fixture or partial banner.
    await expect(page.getByTestId('fixture-banner')).toHaveCount(0);
    await expect(page.getByTestId('partial-banner')).toHaveCount(0);
    await expect(page.getByTestId('exposure-score')).toHaveText('25.1');
    await expect(page.getByTestId('empty-inspector')).toBeVisible();
    await expect(page.getByTestId('score-model-formula')).toContainText('188.5 ÷ 750 × 100 = 25.1');

    // Scope limitations stay disclosed without dominating the dashboard.
    const limitations = page.getByTestId('limitations-note');
    await expect(limitations).toBeVisible();
    await expect(limitations.locator('summary')).toContainText('Scope & limitations (1)');
    await limitations.locator('summary').click();
    await expect(limitations).toContainText('LinkedIn page content was not retrieved');
    await expect(limitations).not.toContainText('TEST FIXTURE');

    expect(errors).toEqual([]);
  });

  test('shows the backend error message inline and re-enables the form', async ({ page }) => {
    const errors = trackErrors(page);
    await mockAnalyzeRoute(page, {
      status: 400,
      payload: { error: 'Validation failed.', details: ['LinkedIn URL is required.'] },
    });

    await page.goto('/', { waitUntil: 'networkidle' });
    await fillValidForm(page);
    await page.getByTestId('submit-assessment').click();

    const formError = page.getByTestId('form-error');
    await expect(formError).toBeVisible();
    await expect(formError).toContainText('Validation failed.');
    await expect(formError).toContainText('LinkedIn URL is required.');
    await expect(page.getByTestId('submit-assessment')).toBeEnabled();
    await expect(page.getByTestId('submit-assessment')).toContainText('Reveal my exposure');
    await expect(page.getByText('Analyzing identity signals…')).toHaveCount(0);
    await expect(page.getByTestId('dashboard')).toHaveCount(0);

    await page.getByLabel('Bio').fill('Updated bio');
    await expect(formError).toHaveCount(0);
    // The browser itself logs the intentionally mocked HTTP 400 resource failure;
    // there must be no uncaught exceptions or script errors.
    expect(errors.filter((entry) => !entry.includes('status of 400'))).toEqual([]);
  });

  test('surfaces partial-analysis limitations prominently when the backend reports them', async ({ page }) => {
    const payload = makeLivePayload({
      analysis_meta: {
        partial: true,
        correlation_status: 'failed',
        specialist_status: {
          identity_osint: { status: 'succeeded', finding_count: 3, error: null },
          social_engineering: {
            status: 'failed',
            finding_count: 0,
            error: 'provider timeout',
          },
          technical_infra: { status: 'succeeded', finding_count: 4, error: null },
        },
        limitations: [
          LINKEDIN_LIMITATION,
          'Social Engineering agent failed: provider timeout. Its findings are absent, so the analysis is partial.',
        ],
      },
    });
    await mockAnalyzeRoute(page, { payload });

    await page.goto('/', { waitUntil: 'networkidle' });
    await fillValidForm(page);
    await page.getByTestId('submit-assessment').click();

    await expect(page.getByTestId('dashboard')).toBeVisible();
    const banner = page.getByTestId('partial-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('This analysis is partial.');
    await expect(banner).toContainText('Social Engineering agent failed: provider timeout');
    await expect(page.getByTestId('fixture-banner')).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// Dashboard, Auditor, graph, and fix preview
// ---------------------------------------------------------------------------

test.describe('dashboard, Auditor, graph, and fix preview', () => {
  test('fixture run shows the labeled banner, score, collapsed Auditor, and full audit trail', async ({ page }) => {
    const errors = trackErrors(page);
    await openFixtureDashboard(page);

    // Labeled fixture everywhere it matters.
    const banner = page.getByTestId('fixture-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('Demo data — not a live analysis.');
    await expect(banner).toContainText('Maya Chen');
    await expect(banner).toContainText('No live retrieval, LLM calls, or database writes occurred.');
    await expect(page.locator('.fixture-chip')).toHaveText('Test fixture');

    // Score strip.
    await expect(page.getByTestId('exposure-score')).toHaveText('25.1');
    await expect(page.getByTestId('fixed-preview-label')).toHaveCount(0);
    await expect(page.getByTestId('score-model-formula')).toContainText('188.5 ÷ 750 × 100 = 25.1');
    await expect(page.getByTestId('score-selected-formula')).toHaveCount(0);
    await expect(page.getByTestId('empty-inspector')).toContainText('Select a node to inspect');

    // Graph canvas is a real, sized WebGL canvas, not a placeholder.
    const canvas = page.locator('canvas');
    await expect(canvas).toBeVisible();
    const canvasBox = await canvas.boundingBox();
    expect(canvasBox.width).toBeGreaterThan(800);
    expect(canvasBox.height).toBeGreaterThan(500);
    await expect(page.locator('.graph-fallback')).toHaveCount(0);

    // Auditor is collapsed by default and shows the exact required header.
    const toggle = page.getByTestId('auditor-toggle');
    await expect(page.getByTestId('auditor-summary')).toHaveText('10 raw findings → 6 confirmed.');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('auditor-body')).toHaveCount(0);

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const body = page.getByTestId('auditor-body');
    await expect(body).toBeVisible();
    await expect(body.locator('.auditor-group')).toHaveCount(3);
    await expect(page.getByTestId('auditor-group-identity_osint')).toContainText('Identity & OSINT');
    await expect(page.getByTestId('auditor-group-social_engineering')).toContainText('Social Engineering');
    await expect(page.getByTestId('auditor-group-technical_infra')).toContainText('Technical & Infrastructure');

    const acceptedItems = body.locator('.auditor-item-accepted');
    const rejectedItems = body.locator('.auditor-item-rejected');
    await expect(acceptedItems).toHaveCount(6);
    await expect(rejectedItems).toHaveCount(4);
    await expect(rejectedItems.locator('.auditor-reason')).toHaveCount(4);
    await expect(acceptedItems.locator('.auditor-reason')).toHaveCount(0);
    await expect(acceptedItems.locator('.auditor-fix')).toHaveCount(6);

    // Code-gate rejections and Auditor-model rejections are both visible with reasons.
    await expect(rejectedItems.filter({ hasText: 'no verifiable source' })).toHaveCount(2);
    await expect(rejectedItems.filter({ hasText: 'outdated Argo CD release' })).toContainText(
      'does not state an Argo CD version',
    );
    await expect(rejectedItems.filter({ hasText: 'admin panel' })).toContainText(
      'does not mention an admin panel',
    );
    await expect(body).toContainText('general knowledge');
    await expect(body).toContainText('assumed');

    await toggle.click();
    await expect(page.getByTestId('auditor-body')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('a finding with a missing source reference still opens instead of blanking the page', async ({ page }) => {
    const errors = trackErrors(page);
    const result = buildDemoFixture();
    const target = result.findings.find((finding) => finding.status === 'accepted');
    delete target.source_reference;
    const entry = {
      id: 'scan-missing-ref',
      savedAt: new Date().toISOString(),
      profile: { label: 'missing-ref-demo' },
      score: 25.1,
      rawTotal: 188.5,
      rawCount: 10,
      acceptedCount: 6,
      correlationCount: 2,
      pathCount: 2,
      isTestFixture: true,
      result,
    };
    await page.addInitScript((payload) => {
      window.localStorage.setItem('obscura.scan-history.v1', JSON.stringify([payload]));
    }, entry);
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByTestId('open-past-scans').click();
    await expect(page.getByTestId('dashboard')).toBeVisible();
    await page.locator('.side-link', { hasText: 'Exposure map' }).click();
    await page.waitForTimeout(500);

    await page.locator('.map-tags .tag', { hasText: 'Employer & platform' }).click();
    await expect(page.getByTestId('finding-panel')).toBeVisible();
    await expect(page.getByTestId('finding-source')).toHaveText('No source reference recorded');
    await expect(page.getByTestId('finding-error')).toHaveCount(0);
    await expect(page.getByTestId('dashboard')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('finding index selects a finding and the back control restores the index', async ({ page }) => {
    const errors = trackErrors(page);
    await openFixtureDashboard(page);

    const index = page.getByTestId('finding-index');
    await expect(index).toBeVisible();
    await expect(index.locator('.finding-index-item')).toHaveCount(6);

    await index.locator('.finding-index-item').nth(4).click();
    const panel = page.getByTestId('finding-panel');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText('Finding 05');
    await expect(panel.locator('.finding-claim')).toContainText(
      'public README discloses the staging Argo CD hostname',
    );
    await expect(page.getByTestId('score-selected-formula')).toHaveText('5 × 7 × 1.5 = 52.5');

    await page.getByTestId('back-to-findings').click();
    await expect(page.getByTestId('empty-inspector')).toBeVisible();
    await expect(page.getByTestId('finding-panel')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('supports raycast node selection, evidence inspection, exact scoring math, and partner navigation', async ({ page }) => {
    const errors = trackErrors(page);
    await openFixtureDashboard(page);
    const { points } = await graphGeometry(page);

    // Map labels are short topic phrases (2–3 words), not full claims.
    const labels = await page.locator('.map-tags .tag').allTextContents();
    expect(labels).toEqual([
      'You',
      'Employer & platform',
      'Portfolio overlap',
      'GitHub profile',
      'Bio invitation',
      'Staging infra',
      'Token workflow',
    ]);
    expect(labels.every((label) => label.length <= 24)).toBe(true);

    // Hovering a crystal shows no popover; clicking still selects via Three.js raycasting.
    await page.mouse.move(points[4].x, points[4].y);
    await expect(page.getByTestId('graph-tooltip')).toHaveCount(0);
    await page.mouse.click(points[4].x, points[4].y);
    const panel = page.getByTestId('finding-panel');
    await expect(panel).toBeVisible();
    await expect(page.getByTestId('empty-inspector')).toHaveCount(0);
    await expect(panel.locator('.finding-claim')).toContainText(
      'The public README discloses the staging Argo CD hostname',
    );
    await expect(panel).toContainText('Finding 05');
    await expect(panel).toContainText('Confirmed');
    await expect(panel).toContainText('Technical & Infrastructure');
    await expect(page.getByTestId('finding-source')).toHaveText(
      'github_readme:maya-chen-demo/atlas-deploy-kit',
    );
    await expect(panel).toContainText('Retrieved public source');
    await expect(panel.locator('.indicator-severity')).toContainText('4/5');
    await expect(panel.locator('.indicator-severity')).toContainText('High');
    await expect(panel.locator('.indicator-quality')).toContainText('5/5');
    await expect(panel).toContainText('Recommended fix');
    await expect(panel).toContainText('Remove environment hostnames');

    // Actual scoring calculation appears in both the panel and score strip.
    await expect(page.getByTestId('finding-formula')).toHaveText(/5\s*×\s*7\s*×\s*1\.5\s*=\s*52\.5/);
    await expect(page.getByTestId('score-selected-formula')).toHaveText('5 × 7 × 1.5 = 52.5');
    await expect(panel).toContainText('Correlated ×1.5');
    await expect(panel).toContainText('Paired with Finding 01');
    await expect(panel).toContainText('atlas-deployer service account');

    // Captured evidence is inspectable from the panel.
    await panel.locator('.evidence-details summary').click();
    await expect(panel.locator('.evidence-details pre')).toContainText('argocd.staging.northstar-robotics.example');
    await expect(panel.locator('.evidence-details pre')).toContainText('90-day TTL');

    // Partner navigation selects the correlated finding.
    await panel.getByRole('button', { name: 'Inspect →' }).click();
    await expect(panel.locator('.finding-claim')).toContainText(
      'The bio names a current employer (Northstar Robotics)',
    );
    await expect(panel).toContainText('Finding 01');
    await expect(panel).toContainText('Paired with Finding 05');
    await expect(page.getByTestId('finding-formula')).toHaveText(/5\s*×\s*4\s*×\s*1\.5\s*=\s*30/);
    await expect(page.getByTestId('score-selected-formula')).toHaveText('5 × 4 × 1.5 = 30');

    // A non-correlated finding keeps the 1.0 multiplier. The portfolio finding
    // is accepted index 1 (Finding 02); it sits outside both correlation pairs.
    await page.mouse.click(points[1].x, points[1].y);
    await expect(panel.locator('.finding-claim')).toContainText(
      'The portfolio repeats the employer, internal platform name',
    );
    await expect(panel).toContainText('Finding 02');
    await expect(panel).toContainText('Base multiplier ×1.0');
    await expect(panel).toContainText('Not part of a confirmed correlation pair');
    await expect(page.getByTestId('finding-formula')).toHaveText(/4\s*×\s*4\s*×\s*1\.0\s*=\s*16/);

    expect(errors).toEqual([]);
  });

  test('Mark as fixed updates the score instantly, labels the preview, and restores exactly on uncheck', async ({ page }) => {
    const errors = trackErrors(page);
    await openFixtureDashboard(page);
    const { points } = await graphGeometry(page);

    await page.mouse.click(points[4].x, points[4].y); // Finding 05, contribution 52.5
    const panel = page.getByTestId('finding-panel');
    await expect(panel).toBeVisible();

    const score = page.getByTestId('exposure-score');
    const checkbox = page.getByTestId('mark-fixed');
    await expect(score).toHaveText('25.1');
    await expect(checkbox).not.toBeChecked();
    await expect(page.getByTestId('fixed-preview-label')).toHaveCount(0);
    await expect(page.getByTestId('finding-fixed-label')).toHaveCount(0);
    await expect(page.getByTestId('original-score')).toHaveCount(0);
    await expect(page.getByTestId('score-meter-fill')).toHaveAttribute('style', /width: 25\./);

    const canvasBefore = await page.locator('canvas').screenshot();

    // Mark the finding as fixed in the preview.
    await checkbox.check();
    await expect(checkbox).toBeChecked();
    await expect(score).toHaveText('18.1');
    // The fixed node desaturates in the WebGL canvas as well as in the score.
    await page.waitForTimeout(150);
    const canvasAfter = await page.locator('canvas').screenshot();
    expect(canvasBefore.equals(canvasAfter)).toBe(false);
    await expect(page.getByTestId('original-score')).toHaveText('25.1');
    await expect(page.getByTestId('fixed-preview-label')).toHaveText('Fixed — preview only');
    await expect(page.getByTestId('finding-fixed-label')).toHaveText('Fixed — preview only');
    await expect(page.getByTestId('score-model-formula')).toContainText('(188.5 − 52.5) ÷ 750 × 100 = 18.1');
    await expect(page.getByTestId('score-meter-fill')).toHaveAttribute('style', /width: 18\.1/);
    await expect(panel.locator('.simulated-chip')).toHaveText('Marked as fixed');
    await expect(panel).toContainText('Fixed — preview only');
    await expect(page.locator('.map-tags .tag.fixed')).toHaveCount(1);

    // The stored contribution calculation is unchanged; only the preview total moves.
    await expect(page.getByTestId('finding-formula')).toHaveText(/5\s*×\s*7\s*×\s*1\.5\s*=\s*52\.5/);

    // Uncheck — instant restoration, no residual fixed labeling.
    await checkbox.uncheck();
    await expect(checkbox).not.toBeChecked();
    await expect(score).toHaveText('25.1');
    await expect(page.getByTestId('fixed-preview-label')).toHaveCount(0);
    await expect(page.getByTestId('finding-fixed-label')).toHaveCount(0);
    await expect(page.getByTestId('original-score')).toHaveCount(0);
    await expect(page.getByTestId('score-model-formula')).toContainText('188.5 ÷ 750 × 100 = 25.1');
    await expect(page.getByTestId('score-meter-fill')).toHaveAttribute('style', /width: 25\./);
    await expect(page.locator('.map-tags .tag.fixed')).toHaveCount(0);

    // Marking two findings as fixed subtracts both stored contributions.
    await checkbox.check();
    const { points: points2 } = await graphGeometry(page);
    await page.mouse.click(points2[0].x, points2[0].y); // Finding 01, contribution 30
    await expect(panel).toContainText('Finding 01');
    // The previously fixed Finding 05 must still be counted.
    await expect(page.getByTestId('mark-fixed')).not.toBeChecked();
    await page.getByTestId('mark-fixed').check();
    // 188.5 − 52.5 − 30 = 106 → 14.1
    await expect(score).toHaveText('14.1');
    await expect(page.getByTestId('score-model-formula')).toContainText('(188.5 − 82.5) ÷ 750 × 100 = 14.1');

    expect(errors).toEqual([]);
  });

  test('Fix all issues marks every finding fixed at once, then clears the preview', async ({ page }) => {
    const errors = trackErrors(page);
    await openFixtureDashboard(page);

    const fixAll = page.getByTestId('fix-all-issues');
    await expect(fixAll).toHaveText('Fix all issues');
    await expect(fixAll).toHaveAttribute('aria-pressed', 'false');
    await fixAll.click();

    await expect(fixAll).toHaveText('Clear all fixed');
    await expect(fixAll).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('exposure-score')).toHaveText('0.0');
    await expect(page.getByTestId('fixed-preview-label')).toHaveText('Fixed — preview only');
    await expect(page.getByTestId('original-score')).toHaveText('25.1');
    await expect(page.getByTestId('score-model-formula')).toContainText(
      '(188.5 − 188.5) ÷ 750 × 100 = 0.0',
    );
    await expect(page.locator('.map-tags .tag.fixed')).toHaveCount(6);
    await expect(page.getByTestId('finding-panel')).toHaveCount(0);

    // The dossier reflects the same fixed state.
    await page.locator('.finding-index-item').first().click();
    const panel = page.getByTestId('finding-panel');
    await expect(page.getByTestId('mark-fixed')).toBeChecked();
    await expect(page.getByTestId('finding-fixed-label')).toHaveText('Fixed — preview only');
    await expect(page.getByTestId('fix-all-from-panel')).toHaveText('Clear all fixed');
    await expect(panel.locator('.simulated-chip')).toHaveText('Marked as fixed');

    // Clear all fixed restores the stored assessment exactly.
    await fixAll.click();
    await expect(fixAll).toHaveText('Fix all issues');
    await expect(page.getByTestId('exposure-score')).toHaveText('25.1');
    await expect(page.getByTestId('fixed-preview-label')).toHaveCount(0);
    await expect(page.getByTestId('mark-fixed')).not.toBeChecked();
    await expect(page.locator('.map-tags .tag.fixed')).toHaveCount(0);

    expect(errors).toEqual([]);
  });

  test('the map shows no hover popovers and keeps attack-path context in the dossier and paths page', async ({ page }) => {
    const errors = trackErrors(page);
    await openFixtureDashboard(page);
    const { points, paths } = await graphGeometry(page);

    // Hovering a node, hovering a path, or clicking a path never opens a popover.
    await page.mouse.move(points[4].x, points[4].y);
    await expect(page.getByTestId('graph-tooltip')).toHaveCount(0);
    await page.mouse.move(paths[0].midpoint.x, paths[0].midpoint.y);
    await expect(page.getByTestId('graph-tooltip')).toHaveCount(0);
    await page.mouse.click(paths[0].midpoint.x, paths[0].midpoint.y);
    await expect(page.getByTestId('graph-tooltip')).toHaveCount(0);
    await expect(page.getByTestId('finding-panel')).toHaveCount(0);

    // The combined-risk description remains available in the finding dossier.
    await page.mouse.click(points[4].x, points[4].y);
    const panel = page.getByTestId('finding-panel');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText('Correlated ×1.5');
    await expect(panel).toContainText(
      "Naming Atlas Fleet Console in the bio lets an attacker match the public README's staging Argo CD host and atlas-deployer service account to a real internal system.",
    );

    // And on the dedicated Attack paths page.
    await page.locator('.side-link', { hasText: 'Attack paths' }).click();
    const ledger = page.getByTestId('attack-paths');
    await expect(ledger).toContainText('atlas-deployer service account');
    await expect(ledger).toContainText('90-day deployment-token workflow');

    expect(errors).toEqual([]);
  });

  test('dragging rotates and the wheel zooms the map, and New assessment resets the session', async ({ page }) => {
    const errors = trackErrors(page);
    await openFixtureDashboard(page);
    const canvas = page.locator('canvas');
    const rect = await canvas.boundingBox();

    // Rotate by dragging empty space.
    const before = await canvas.screenshot();
    await page.mouse.move(rect.x + 60, rect.y + 90);
    await page.mouse.down();
    await page.mouse.move(rect.x + 250, rect.y + 150, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(450);
    const afterDrag = await canvas.screenshot();
    expect(before.equals(afterDrag)).toBe(false);

    // Zoom with the wheel.
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.wheel(0, -500);
    await page.waitForTimeout(450);
    const afterZoom = await canvas.screenshot();
    expect(afterDrag.equals(afterZoom)).toBe(false);

    // Mark a finding as fixed then leave; a new assessment must start clean.
    await page.mouse.click(rect.x + 60, rect.y + 500); // harmless empty-area click
    const { points } = await graphGeometry(page);
    await page.mouse.click(points[0].x, points[0].y);
    // Camera moved, so fall back to the keyboard-accessible node if raycast misses after orbit.
    if ((await page.getByTestId('finding-panel').count()) === 0) {
      await page.locator('.sr-only button', { hasText: 'Select Finding 01' }).evaluate((el) => el.click());
    }
    await expect(page.getByTestId('finding-panel')).toBeVisible();
    await page.getByTestId('mark-fixed').check();
    await expect(page.getByTestId('fixed-preview-label')).toBeVisible();

    await page.getByTestId('new-assessment').click();
    await expect(page.getByRole('heading', { name: 'See what your footprint reveals.' })).toBeVisible();
    await expect(page.getByTestId('dashboard')).toHaveCount(0);
    await expect(page.getByLabel('LinkedIn URL')).toHaveValue('');
    // Unmounting the dashboard must dispose the Three.js canvas completely.
    await expect(page.locator('canvas')).toHaveCount(0);

    await page.getByTestId('load-fixture').click();
    await expect(page.getByTestId('dashboard')).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page.locator('canvas')).toHaveCount(1);
    await expect(page.getByTestId('exposure-score')).toHaveText('25.1');
    await expect(page.getByTestId('fixed-preview-label')).toHaveCount(0);
    await expect(page.getByTestId('empty-inspector')).toBeVisible();
    await expect(page.getByTestId('finding-panel')).toHaveCount(0);

    expect(errors).toEqual([]);
  });

  test('every accepted finding is reachable by keyboard through the accessible node list', async ({ page }) => {
    await openFixtureDashboard(page);
    const accessibleButtons = page.locator('.sr-only button');
    await expect(accessibleButtons).toHaveCount(6);
    await expect(accessibleButtons.nth(0)).toContainText('Select Finding 01');
    await accessibleButtons.nth(0).evaluate((el) => el.click());
    const panel = page.getByTestId('finding-panel');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText('Finding 01');
    await expect(page.getByTestId('finding-formula')).toHaveText(/5\s*×\s*4\s*×\s*1\.5\s*=\s*30/);
  });
});

// ---------------------------------------------------------------------------
// Responsive layouts
// ---------------------------------------------------------------------------

test.describe('responsive mobile layout', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('fits the landing and dashboard without horizontal overflow and keeps the graph usable', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/', { waitUntil: 'networkidle' });

    const landingOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(landingOverflow).toBe(false);
    await expect(page.locator('h1')).toContainText('Your footprint tells a story.');
    // No conflicting viewport scaling; form fields remain comfortably wide.
    const linkedInBox = await page.getByLabel('LinkedIn URL').boundingBox();
    expect(linkedInBox.width).toBeGreaterThan(280);
    expect(linkedInBox.x).toBeGreaterThanOrEqual(12);

    await page.getByTestId('load-fixture').click();
    await expect(page.getByTestId('dashboard')).toBeVisible();
    await page.waitForTimeout(500);

    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false);
    const canvas = page.locator('canvas');
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box.width).toBeGreaterThan(330);
    expect(box.height).toBeGreaterThan(380);
    await expect(page.getByTestId('fixture-banner')).toBeVisible();
    await expect(page.getByTestId('exposure-score')).toHaveText('25.1');

    // Raycast selection still works at mobile size; the inspector stacks beneath the graph.
    const { points } = await graphGeometry(page);
    const nodePoint = points[0];
    await page.mouse.click(nodePoint.x, nodePoint.y);
    const panel = page.getByTestId('finding-panel');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText('Finding 01');
    await expect(page.getByTestId('finding-formula')).toHaveText(/5\s*×\s*4\s*×\s*1\.5\s*=\s*30/);
    const panelBox = await panel.boundingBox();
    const canvasBox = await canvas.boundingBox();
    expect(panelBox.y).toBeGreaterThan(canvasBox.y + canvasBox.height);

    // Mark as fixed works on mobile too: Finding 01 contributes 5 × 4 × 1.5 = 30.
    // 188.5 − 30 = 158.5 → 158.5 / 750 × 100 = 21.1.
    await page.getByTestId('mark-fixed').check();
    await expect(page.getByTestId('fixed-preview-label')).toBeVisible();
    await expect(page.getByTestId('exposure-score')).toHaveText('21.1');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false);

    // Auditor expands without overflowing horizontally.
    await page.getByTestId('auditor-toggle').click();
    await expect(page.getByTestId('auditor-body')).toBeVisible();
    await expect(page.locator('.auditor-item-accepted')).toHaveCount(6);
    await expect(page.locator('.auditor-item-rejected')).toHaveCount(4);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false);

    expect(errors).toEqual([]);
  });
});

test.describe('responsive tablet layout', () => {
  test.use({ viewport: { width: 768, height: 1024 } });

  test('stacks the inspector below the graph and remains overflow-free after selection', async ({ page }) => {
    await openFixtureDashboard(page);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false);
    const { points } = await graphGeometry(page);
    await page.mouse.click(points[4].x, points[4].y);
    await expect(page.getByTestId('finding-panel')).toBeVisible();
    await expect(page.getByTestId('finding-formula')).toHaveText(/5\s*×\s*7\s*×\s*1\.5\s*=\s*52\.5/);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false);
  });
});
