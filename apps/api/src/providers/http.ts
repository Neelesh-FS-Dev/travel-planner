// Outbound HTTP for provider adapters: timeout, retry with jitter, circuit breaker, daily quota.
import type { KV } from "../kv.js";
import { providerErrors, providerLatency } from "../observability.js";
import { SpanStatusCode, trace } from "@opentelemetry/api";
import { AppError, providerUnavailable } from "../errors.js";

export type Fetch = typeof fetch;

export interface ClientOptions {
  name: string;
  fetch: Fetch;
  timeoutMs: number;
  retries?: number; // only for idempotent requests
  kv?: KV;
  dailyQuota?: number; // hard cap per UTC day; breaker opens at 90%
  breaker?: { windowMs?: number; minCalls?: number; failureRatio?: number; openMs?: number };
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

type State = "closed" | "open" | "half-open";

interface Sample { t: number; ok: boolean }

export class ProviderClient {
  private samples: Sample[] = [];
  private state: State = "closed";
  private openedAt = 0;
  private probing = false;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private readonly b: Required<NonNullable<ClientOptions["breaker"]>>;

  constructor(private readonly o: ClientOptions) {
    this.now = o.now ?? Date.now;
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.random = o.random ?? Math.random;
    this.b = { windowMs: 30_000, minCalls: 20, failureRatio: 0.5, openMs: 30_000, ...o.breaker };
  }

  get breakerState(): State {
    return this.state;
  }

  /** Performs a request. `idempotent` requests are retried on 429/5xx/network errors. */
  async request(url: string, init: RequestInit & { idempotent?: boolean } = {}): Promise<Response> {
    const span = trace.getTracer("travel-planner.providers").startSpan(`provider ${this.o.name}`, {
      attributes: { "provider.name": this.o.name, "http.request.method": init.method ?? "GET", "url.template": url.split("?")[0] },
    });
    try {
      const res = await this.requestInner(url, init);
      span.setAttribute("http.response.status_code", res.status);
      return res;
    } catch (err) {
      span.setStatus({ code: SpanStatusCode.ERROR, message: String((err as Error).message) });
      throw err;
    } finally {
      span.end();
    }
  }

  private async requestInner(url: string, init: RequestInit & { idempotent?: boolean }): Promise<Response> {
    await this.checkQuota();
    this.admit();
    const retries = init.idempotent ? (this.o.retries ?? 2) : 0;
    let lastErr: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const started = this.now();
      try {
        const res = await this.o.fetch(url, { ...init, signal: AbortSignal.timeout(this.o.timeoutMs) });
        const retryable = res.status === 429 || res.status >= 500;
        providerLatency.observe({ provider: this.o.name, outcome: String(res.status) }, (this.now() - started) / 1000);
        if (!retryable) {
          this.record(true);
          return res;
        }
        providerErrors.inc({ provider: this.o.name, reason: `http_${res.status}` });
        lastErr = new Error(`HTTP ${res.status}`);
        if (attempt < retries) {
          const retryAfter = Number(res.headers.get("retry-after"));
          await this.sleep(retryAfter > 0 ? retryAfter * 1000 : this.backoff(attempt));
          continue;
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        providerErrors.inc({ provider: this.o.name, reason: "network" });
        lastErr = err;
        if (attempt < retries) {
          await this.sleep(this.backoff(attempt));
          continue;
        }
      }
    }
    this.record(false);
    throw providerUnavailable(this.o.name, { cause: lastErr });
  }

  /** Exponential backoff with full jitter: random(0, 200ms * 2^attempt). */
  backoff(attempt: number): number {
    return Math.floor(this.random() * 200 * 2 ** attempt);
  }

  private admit() {
    if (this.state === "closed") return;
    if (this.state === "open") {
      if (this.now() - this.openedAt < this.b.openMs) throw providerUnavailable(this.o.name);
      this.state = "half-open";
    }
    if (this.probing) throw providerUnavailable(this.o.name);
    this.probing = true;
  }

  private record(ok: boolean) {
    const t = this.now();
    if (this.state === "half-open") {
      this.probing = false;
      this.state = ok ? "closed" : "open";
      if (!ok) this.openedAt = t;
      if (ok) this.samples = [];
      return;
    }
    this.samples.push({ t, ok });
    this.samples = this.samples.filter((s) => t - s.t <= this.b.windowMs);
    const failures = this.samples.filter((s) => !s.ok).length;
    if (this.samples.length >= this.b.minCalls && failures / this.samples.length >= this.b.failureRatio) {
      this.state = "open";
      this.openedAt = t;
    }
  }

  private async checkQuota() {
    if (!this.o.kv || !this.o.dailyQuota) return;
    const day = new Date(this.now()).toISOString().slice(0, 10);
    const count = await this.o.kv.incr(`quota:${this.o.name}:${day}`, 2 * 86_400);
    if (count > this.o.dailyQuota * 0.9) {
      providerErrors.inc({ provider: this.o.name, reason: "quota" });
      throw providerUnavailable(this.o.name);
    }
  }
}
