const STORAGE_KEY = 'obscura.scan-history.v1';
const MAX_ENTRIES = 24;

function getStorage() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const probe = '__obscura_storage_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return null;
  }
}

function findEvidenceValue(result, types) {
  const evidence = Array.isArray(result?.evidence) ? result.evidence : [];
  for (const type of types) {
    const item = evidence.find(
      (entry) =>
        entry &&
        entry.source_type === type &&
        typeof entry.original_value === 'string' &&
        entry.original_value.trim().length > 0,
    );
    if (item) return item.original_value.trim();
  }
  return null;
}

/** Derive a readable profile identity from the submitted evidence catalog. */
export function deriveProfile(result) {
  const github = findEvidenceValue(result, ['github_username']);
  const linkedin = findEvidenceValue(result, ['linkedin_url']);
  const portfolio = findEvidenceValue(result, ['portfolio_url']);
  const bio = findEvidenceValue(result, ['bio']);

  const linkedinHandle =
    linkedin?.match(/linkedin\.com\/in\/([^/?#]+)/i)?.[1] ??
    linkedin?.match(/linkedin\.com\/([^/?#]+)/i)?.[1] ??
    null;

  let label = github || linkedinHandle || portfolio || linkedin || 'Unnamed footprint';
  if (portfolio && label === portfolio) {
    label = portfolio.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  }

  return {
    label,
    github: github || null,
    linkedin: linkedin || null,
    portfolio: portfolio || null,
    bioSnippet: bio ? bio.slice(0, 180) : null,
  };
}

function countPaths(result) {
  const correlations = Array.isArray(result?.correlations) ? result.correlations : [];
  const acceptedIds = new Set(
    (Array.isArray(result?.findings) ? result.findings : [])
      .filter((finding) => finding && finding.status === 'accepted')
      .map((finding) => finding.id),
  );
  let count = 0;
  const seen = new Set();
  for (const correlation of correlations) {
    if (!correlation) continue;
    const a = correlation.finding_id_a;
    const b = correlation.finding_id_b;
    if (!acceptedIds.has(a) || !acceptedIds.has(b) || a === b) continue;
    const key = [a, b].sort().join('::');
    if (seen.has(key)) continue;
    seen.add(key);
    count += 1;
  }
  return count;
}

export function createHistoryEntry(result) {
  const findings = Array.isArray(result?.findings) ? result.findings : [];
  const acceptedCount = Number.isFinite(Number(result?.accepted_count))
    ? Number(result.accepted_count)
    : findings.filter((finding) => finding && finding.status === 'accepted').length;
  const rawCount = Number.isFinite(Number(result?.raw_count))
    ? Number(result.raw_count)
    : findings.length;

  return {
    id: `scan-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    savedAt: new Date().toISOString(),
    profile: deriveProfile(result),
    score: Number.isFinite(Number(result?.total_score)) ? Number(result.total_score) : 0,
    rawTotal: Number.isFinite(Number(result?.raw_total)) ? Number(result.raw_total) : 0,
    rawCount,
    acceptedCount,
    correlationCount: Array.isArray(result?.correlations) ? result.correlations.length : 0,
    pathCount: countPaths(result),
    isTestFixture: Boolean(result?.is_test_fixture || result?.analysis_meta?.test_fixture),
    result,
  };
}

export function loadHistory() {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry) => entry && typeof entry === 'object' && entry.result)
      .sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime());
  } catch {
    return [];
  }
}

export function saveScan(result) {
  const entry = createHistoryEntry(result);
  const storage = getStorage();
  if (!storage) return entry;
  const next = [entry, ...loadHistory()].slice(0, MAX_ENTRIES);
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage quota exceeded — keep the most recent scans only.
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(next.slice(0, 8)));
    } catch {
      // Give up on persistence for this entry; the live session still works.
    }
  }
  return entry;
}

export function deleteScan(id) {
  const storage = getStorage();
  if (!storage) return;
  const next = loadHistory().filter((entry) => entry.id !== id);
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage failures.
  }
}

export function clearHistory() {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
}

export function formatHistoryTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown time';
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return `Today · ${time}`;
  const day = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `${day} · ${time}`;
}
