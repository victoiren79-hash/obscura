export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: string[];

  constructor(message: string, options: { status?: number; code?: string; details?: string[] } = {}) {
    super(message);
    this.name = 'AppError';
    this.status = options.status ?? 500;
    this.code = options.code ?? 'internal_error';
    this.details = options.details ?? [];
  }
}

export class ConfigurationError extends AppError {
  constructor(message: string) {
    super(message, { status: 503, code: 'configuration_error' });
    this.name = 'ConfigurationError';
  }
}

export class InputValidationError extends AppError {
  constructor(details: string[]) {
    super('Validation failed.', { status: 400, code: 'validation_error', details });
    this.name = 'InputValidationError';
  }
}

export class UpstreamError extends AppError {
  constructor(message: string, code = 'upstream_error') {
    super(message, { status: 502, code });
    this.name = 'UpstreamError';
  }
}

/** Produce a bounded, single-line error message safe to show to the user. */
export function safeErrorMessage(error: unknown, maxLength = 280): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : 'Unknown error';
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Unknown error';
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1)}…` : cleaned;
}
