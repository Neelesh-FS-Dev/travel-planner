import type { FastifyInstance, FastifyRequest } from "fastify";
import { AppError } from "./errors.js";
import { registry } from "./observability.js";
import { captureException } from "./sentry.js";

export function registerErrorHandling(app: FastifyInstance) {
  app.setErrorHandler((err: Error & { statusCode?: number; code?: string; validation?: unknown }, req, reply) => {
    const requestId = req.id;
    let status = 500;
    let code = "internal_error";
    let detail = "unexpected error";
    let errors: { path: string; code: string }[] | undefined;

    if (err instanceof AppError) {
      status = err.status;
      code = err.code;
      detail = err.message;
      errors = err.extra?.errors;
      if (err.retryAfter) void reply.header("retry-after", String(err.retryAfter));
    } else if (typeof err.statusCode === "number" && err.statusCode < 500) {
      // Fastify's own errors (bad JSON, body too large, unsupported media type).
      status = err.statusCode;
      code = status === 413 ? "payload_too_large" : status === 415 ? "unsupported_media_type" : "bad_request";
      detail = status === 413 ? "request body too large" : "malformed request";
    } else {
      req.log.error({ err }, "unhandled error");
      captureException(err, { requestId });
    }

    void reply
      .code(status)
      .type("application/problem+json")
      .send({
        type: `https://travel.example/problems/${code}`,
        title: titleFor(status),
        status,
        detail,
        instance: req.url.split("?")[0],
        requestId,
        ...(errors ? { errors } : {}),
      });
  });

  app.setNotFoundHandler((req, reply) => {
    void reply.code(404).type("application/problem+json").send({
      type: "https://travel.example/problems/not_found",
      title: "Not Found",
      status: 404,
      detail: "route not found",
      instance: req.url.split("?")[0],
      requestId: req.id,
    });
  });
}

const titleFor = (s: number) =>
  ({ 401: "Unauthorized", 403: "Forbidden", 404: "Not Found", 409: "Conflict", 410: "Gone", 412: "Precondition Failed", 413: "Payload Too Large", 415: "Unsupported Media Type", 422: "Unprocessable Content", 429: "Too Many Requests", 503: "Service Unavailable" })[s] ?? (s >= 500 ? "Internal Server Error" : "Bad Request");

export function registerSecurityHeaders(app: FastifyInstance) {
  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    reply.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Cross-Origin-Resource-Policy", "same-site");
    return payload;
  });
}

export function registerMetrics(app: FastifyInstance) {
  app.get("/metrics", async (_req, reply) => {
    reply.type(registry.contentType);
    return registry.metrics();
  });
}

export const clientIp = (req: FastifyRequest) => req.ip;
