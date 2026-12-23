const FALLBACK_SEVERITY = {
  1: '#22c55e',
  2: '#a3e635',
  3: '#facc15',
  4: '#fb923c',
  5: '#ef4444',
};

function readCssVariable(name, fallback) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return fallback;
  try {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return value || fallback;
  } catch {
    return fallback;
  }
}

/** Colors come from the shared CSS custom properties so 2D UI and 3D graph agree. */
export function severityColor(severity) {
  const key = Number(severity) in FALLBACK_SEVERITY ? Number(severity) : 3;
  return readCssVariable(`--severity-${key}`, FALLBACK_SEVERITY[key]);
}

export function simulatedColor() {
  return readCssVariable('--simulated', '#6b7280');
}

export const SEVERITY_FALLBACK_COLORS = FALLBACK_SEVERITY;
