// Errors that map to RFC 9457 problem+json responses.
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly extra?: { errors?: { path: string; code: string }[]; current?: unknown },
  ) {
    super(message);
  }
  retryAfter?: number;
}

export const badRequest = (msg: string, errors?: { path: string; code: string }[]) =>
  new AppError(422, "validation_failed", msg, { errors });
export const notFound = (what = "resource") => new AppError(404, "not_found", `${what} not found`);
export const unauthorized = (msg = "authentication required") => new AppError(401, "unauthorized", msg);
export const forbidden = (msg = "forbidden") => new AppError(403, "forbidden", msg);
export const gone = (what = "resource") => new AppError(410, "gone", `${what} was deleted`);
export const providerUnavailable = (provider: string, opts?: { cause?: unknown }) => {
  const err = new AppError(503, "provider_unavailable", `${provider} is temporarily unavailable`);
  if (opts?.cause) (err as Error & { cause?: unknown }).cause = opts.cause;
  return err;
};
export const providerNotConfigured = (what: string) =>
  new AppError(503, "provider_not_configured", `${what} search is not enabled yet; use the booking handoff`);
