import * as Sentry from "@sentry/node";

let enabled = false;

export function initSentry(dsn: string | undefined, env: string) {
  if (!dsn) return;
  Sentry.init({ dsn, environment: env, tracesSampleRate: 0.1, sendDefaultPii: false });
  enabled = true;
}

export function captureException(err: unknown, extra: Record<string, unknown>) {
  if (enabled) Sentry.captureException(err, { extra });
}

export async function flushSentry() {
  if (enabled) await Sentry.flush(2000);
}
