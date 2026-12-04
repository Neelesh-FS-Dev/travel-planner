// Errors from the API (RFC 9457 problem+json) and from the network.
export interface Problem {
  type?: string;
  title?: string;
  status: number;
  detail?: string;
  requestId?: string;
  errors?: { path: string; code: string }[];
  current?: unknown;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly problem?: Problem,
  ) {
    super(message);
  }
  get isOffline() {
    return this.status === 0;
  }
  get isConflict() {
    return this.status === 409;
  }
}

export function codeOf(p: Problem | undefined): string {
  const m = p?.type?.match(/problems\/([a-z_]+)$/);
  return m ? m[1] : "unknown";
}

export function toApiError(status: number, body: unknown): ApiError {
  const problem = (body && typeof body === "object" ? (body as Problem) : undefined) ?? undefined;
  const message = problem?.detail ?? (status === 0 ? "You appear to be offline." : `Request failed (${status}).`);
  return new ApiError(status, codeOf(problem), message, problem);
}

/** A network failure is reported as status 0 so callers can queue or show an offline state. */
export const offlineError = () => new ApiError(0, "offline", "You appear to be offline.");
