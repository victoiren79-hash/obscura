/**
 * Deterministic data + geometry helpers for the crystal exposure map.
 *
 * Findings orbit the subject crystal at a severity-scaled distance, with the
 * same vertical rhythm regardless of how many findings survived the Auditor.
 * Keeping this math free of Three.js makes the map's node/path model easy to
 * test and keeps the WebGL scene itself focused on rendering and interaction.
 */
export const MAP_CAMERA_FOV = 42;
export const MAP_INITIAL_VIEW = Object.freeze({
  distance: 21.5,
  minDistance: 13,
  maxDistance: 30,
  rotateX: 0.62,
  rotateY: 0.75,
});

export const MAP_COLORS = Object.freeze({
  void: '#03040a',
  ink: '#aeb9d6',
  dim: '#56607d',
  you: '#6f86d6',
  low: '#0fa3a3',
  medium: '#2f5bff',
  high: '#d0105a',
  path: '#7c4dff',
  flow: '#9d7bff',
  dust: '#33406e',
  fixed: '#222a42',
});

const ORBIT_RADIUS = 8.2;
const SEVERITY_ORBIT_PULL = 2.4;
const VERTICAL_LIFTS = Object.freeze([0.25, -0.2, 0.08, -0.25, 0.2, -0.1]);
const MAX_LABEL_LENGTH = 24;

const LABEL_STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'by', 'can', 'could', 'does', 'exposes',
  'expose', 'exposing', 'for', 'from', 'gives', 'give', 'has', 'have', 'in', 'into', 'is', 'it',
  'its', 'lets', 'let', 'likely', 'making', 'may', 'might', 'names', 'name', 'of', 'on', 'or',
  'our', 'probably', 'public', 'repeats', 'repeat', 'reveals', 'reveal', 'shows', 'show',
  'states', 'state', 'that', 'the', 'their', 'these', 'this', 'those', 'to', 'used', 'using',
  'was', 'were', 'with', 'would', 'you', 'your',
]);

/** Convert the stored 1–5 finding severity to the map's 0–1 scale. */
export function normalizeSeverity(severity) {
  const numeric = Number(severity);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.min(1, numeric / 5));
}

/** Map a normalized severity to the three visual tiers in the legend. */
export function severityTier(severity) {
  const level = Math.max(0, Math.min(1, Number(severity) || 0));
  if (level >= 0.7) return { word: 'High', rank: 3, color: MAP_COLORS.high };
  if (level >= 0.45) return { word: 'Medium', rank: 2, color: MAP_COLORS.medium };
  return { word: 'Low', rank: 1, color: MAP_COLORS.low };
}

function truncateAtWord(text, maxLength) {
  if (text.length <= maxLength) return text;
  const slice = text.slice(0, maxLength - 1);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor(maxLength * 0.55) ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[\s,;:.!?-]+$/g, '')}…`;
}

function truncateHard(text, maxLength) {
  if (text.length <= maxLength) return text;
  const slice = text.slice(0, maxLength);
  const lastSpace = slice.lastIndexOf(' ');
  return (lastSpace >= Math.floor(maxLength * 0.55) ? slice.slice(0, lastSpace) : slice).trim();
}

function mentions(text, ...terms) {
  return terms.some((term) => text.includes(term));
}

function shortTopicLabel(claim) {
  const lower = claim.toLowerCase();

  // Topic rules are ordered from most specific to most general. They describe
  // common public-footprint themes, not any particular fixture claim, and any
  // unmatched claim falls back to its first few meaningful words.
  if (mentions(lower, 'email', 'e-mail') && mentions(lower, 'commit', 'git')) return 'Email in commits';
  if (mentions(lower, 'portfolio') && mentions(lower, 'overlap', 'repeats', 'repeated', 'identical', 'same')) {
    return 'Portfolio overlap';
  }
  if (mentions(lower, 'github profile') || (mentions(lower, 'github') && mentions(lower, 'profile'))) {
    return 'GitHub profile';
  }
  if (mentions(lower, 'bio') && mentions(lower, 'invitation', 'invite', 'ask me', 'contact')) {
    return 'Bio invitation';
  }
  if (mentions(lower, 'readme') && mentions(lower, 'token', 'credential', 'secret', 'ttl', 'workflow')) {
    return 'Token workflow';
  }
  if (
    mentions(lower, 'readme') &&
    mentions(lower, 'hostname', 'namespace', 'service account', 'service-account', 'kubernetes', 'staging', 'endpoint', 'deployment')
  ) {
    return 'Staging infra';
  }
  if (mentions(lower, 'portfolio')) return 'Portfolio page';
  if (mentions(lower, 'readme')) return 'Public README';
  if (mentions(lower, 'bio') && mentions(lower, 'employer', 'company') && mentions(lower, 'platform', 'tool', 'system')) {
    return 'Employer & platform';
  }
  if (mentions(lower, 'employer', 'company') && mentions(lower, 'role', 'title', 'job')) {
    return 'Employer & role';
  }
  if (mentions(lower, 'employer', 'company', 'affiliation')) return 'Employer details';
  if (mentions(lower, 'internal platform', 'internal tool', 'internal system', 'internal project')) {
    return 'Internal platform';
  }
  if (mentions(lower, 'teammate', 'team member', 'colleague', 'coworker')) return 'Named teammates';
  if (mentions(lower, 'tech stack', 'framework', 'dependency', 'language', 'technology')) return 'Tech stack';
  if (mentions(lower, 'activity', 'hours', 'schedule', 'commit time', 'timezone')) return 'Activity hours';
  if (mentions(lower, 'live project', 'project url', 'demo url', 'hosted', 'subdomain')) return 'Live project URL';
  if (mentions(lower, 'location', 'address', 'city', 'country')) return 'Location clue';
  if (mentions(lower, 'phone', 'mobile number')) return 'Phone number';
  if (mentions(lower, 'pretext', 'social engineering', 'impersonat')) return 'Pretext lever';
  if (mentions(lower, 'token', 'credential', 'secret', 'password')) return 'Credential clue';
  if (mentions(lower, 'hostname', 'infrastructure', 'kubernetes', 'namespace')) return 'Infra clue';

  const words = claim
    .split(/[^A-Za-z0-9+#&.-]+/)
    .map((word) => word.replace(/^[.'"-]+|[.'"-]+$/g, ''))
    .filter((word) => word.length > 2 && !LABEL_STOP_WORDS.has(word.toLowerCase()));
  const fallback = words.slice(0, 3).join(' ');
  if (!fallback) return 'Exposure finding';
  return fallback.charAt(0).toUpperCase() + fallback.slice(1);
}

/**
 * A concise floating label for the map: 2–3 words where possible so tags stay
 * unobtrusive. Prefers an explicit short label when provided, otherwise
 * distils the finding claim into a short topic phrase or key-word fallback.
 */
export function compactFindingLabel(finding, index = 0) {
  const explicit = finding?.short_label ?? finding?.map_label ?? finding?.label ?? finding?.title;
  if (typeof explicit === 'string' && explicit.trim()) {
    return truncateAtWord(explicit.replace(/\s+/g, ' ').trim(), MAX_LABEL_LENGTH);
  }

  const claim = typeof finding?.claim === 'string' ? finding.claim.trim() : '';
  if (!claim) return `Finding ${String(index + 1).padStart(2, '0')}`;

  const cleaned = claim
    .replace(/^the\s+/i, '')
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s+([,;:])/g, '$1')
    .replace(/(^|\s)'([^']+)'(?=\s|$|[.,;:])/g, '$1$2')
    .replace(/["“”]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return truncateHard(shortTopicLabel(cleaned), MAX_LABEL_LENGTH);
}

function positionFor(index, total, severity) {
  const angle = total > 0 ? (index / total) * Math.PI * 2 : 0;
  const lift = VERTICAL_LIFTS[index % VERTICAL_LIFTS.length];
  const radius = ORBIT_RADIUS - severity * SEVERITY_ORBIT_PULL;
  const x = Math.cos(angle);
  const z = Math.sin(angle);
  const length = Math.hypot(x, lift, z) || 1;
  return {
    x: (x / length) * radius,
    y: (lift / length) * radius,
    z: (z / length) * radius,
  };
}

/**
 * Build the map model: accepted findings become crystal nodes with tier,
 * size weight, short label, and orbit position; correlations become attack
 * paths between those nodes (invalid/duplicate pairs are skipped).
 */
export function buildExposureMapModel(findings = [], correlations = []) {
  const list = Array.isArray(findings)
    ? findings.filter((finding) => finding && typeof finding === 'object')
    : [];

  const nodes = list.map((finding, index) => {
    const rawSeverity = Number(finding.severity);
    const severity = normalizeSeverity(rawSeverity);
    const tier = severityTier(severity);
    return {
      id: finding.id ?? `finding-${index}`,
      finding,
      index,
      number: String(index + 1).padStart(2, '0'),
      rawSeverity: Number.isFinite(rawSeverity) ? rawSeverity : 0,
      severity,
      tier,
      color: tier.color,
      rank: tier.rank,
      label: compactFindingLabel(finding, index),
      position: positionFor(index, list.length, severity),
    };
  });

  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const paths = [];
  const seenPairs = new Set();

  for (const correlation of Array.isArray(correlations) ? correlations : []) {
    if (!correlation || typeof correlation !== 'object') continue;
    const a = nodeById.get(correlation.finding_id_a);
    const b = nodeById.get(correlation.finding_id_b);
    if (!a || !b || a.id === b.id) continue;

    const pairKey = [a.id, b.id].sort().join('::');
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);

    const key = correlation.id ?? pairKey;
    paths.push({
      key,
      id: key,
      aId: a.id,
      bId: b.id,
      correlation,
      description:
        typeof correlation.combined_risk_description === 'string'
          ? correlation.combined_risk_description
          : '',
    });
  }

  return { nodes, paths };
}
