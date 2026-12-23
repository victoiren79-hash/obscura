import { isSupabaseConfigured, supabase } from './supabaseClient.jsx';
import { buildDemoFixture } from './demoFixture.js';

async function extractFunctionErrorMessage(error, data) {
  if (data && typeof data === 'object') {
    if (Array.isArray(data.details) && data.details.length > 0) {
      return [data.error, ...data.details].filter(Boolean).join(' ');
    }
    if (typeof data.error === 'string' && data.error.trim()) return data.error.trim();
    if (typeof data.message === 'string' && data.message.trim()) return data.message.trim();
  }

  const context = error?.context;
  if (context) {
    try {
      if (typeof context.clone === 'function') {
        const cloned = context.clone();
        const body = await cloned.json();
        if (Array.isArray(body?.details) && body.details.length > 0) {
          return [body.error, ...body.details].filter(Boolean).join(' ');
        }
        if (typeof body?.error === 'string' && body.error.trim()) return body.error.trim();
      }
    } catch {
      // Response body was not JSON; fall through to the generic message.
    }
  }

  if (error && typeof error.message === 'string' && error.message.trim()) {
    return error.message.trim();
  }
  return 'The analysis service could not complete the request. Please try again.';
}

/**
 * The only backend call the browser makes. It invokes the single public
 * `analyze-footprint` Edge Function with the four locked inputs.
 */
export async function analyzeFootprint(formData) {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error(
      'Live analysis is not configured in this build. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, or load the labeled test fixture to explore the demo data.',
    );
  }

  let response;
  try {
    response = await supabase.functions.invoke('analyze-footprint', { body: formData });
  } catch (error) {
    throw new Error(
      error instanceof Error && error.message
        ? `Could not reach the analysis service: ${error.message}`
        : 'Could not reach the analysis service. Check your connection and try again.',
    );
  }

  const { data, error } = response;
  if (error) {
    const message = await extractFunctionErrorMessage(error, data);
    throw new Error(message);
  }

  if (
    !data ||
    typeof data !== 'object' ||
    !Array.isArray(data.findings) ||
    !Array.isArray(data.correlations) ||
    typeof data.total_score !== 'number'
  ) {
    throw new Error('The analysis service returned an unexpected response. Please try again.');
  }

  return data;
}

/**
 * Explicit, user-triggered fallback. Returns deterministic fixture data that is
 * labeled as a test fixture at the top level and inside analysis_meta.
 */
export function loadDemoFixture() {
  return buildDemoFixture();
}
