/**
 * Runtime-agnostic environment access. Supabase Edge Functions run on Deno,
 * while unit tests run on Node. Secrets are only read server-side.
 */
export function getEnv(name: string): string | undefined {
  const deno = (globalThis as { Deno?: { env?: { get(key: string): string | undefined } } }).Deno;
  if (deno?.env?.get) {
    try {
      return deno.env.get(name);
    } catch {
      // Fall through to process.env when the runtime denies env access.
    }
  }
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return proc?.env?.[name];
}

export function requireEnv(name: string): string {
  const value = getEnv(name);
  if (!value || !value.trim()) {
    throw new Error(`Missing required server environment variable: ${name}`);
  }
  return value.trim();
}

export function getEnvNumber(name: string, fallback: number): number {
  const raw = getEnv(name);
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
