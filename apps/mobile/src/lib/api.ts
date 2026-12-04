import { API_URL } from "./config";
import { offlineError, toApiError, ApiError } from "./problem";
import { randomUUID } from "./uuid";

export type TokenProvider = {
  access(): string | null;
  /** Refreshes the access token once, even when many requests fail at the same time. */
  refresh(): Promise<string | null>;
};

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  headers?: Record<string, string>;
  /** Sends an Idempotency-Key. Pass one per user action and reuse it on retries of that action. */
  idempotencyKey?: string | true;
  ifMatch?: number;
  /** Set for endpoints that do not need a session (sign-in, magic-link verify, shared views). */
  anonymous?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export class ApiClient {
  constructor(private readonly tokens: TokenProvider, private readonly base = API_URL, private readonly fetchFn: typeof fetch = (input, init) => fetch(input, init)) {}  // wrapper: browsers reject fetch called with another this

  url(path: string, query?: RequestOptions["query"]) {
    const qs = query
      ? Object.entries(query)
          .filter(([, v]) => v !== undefined && v !== null && v !== "")
          .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
          .join("&")
      : "";
    return `${this.base}/v1${path}${qs ? `?${qs}` : ""}`;
  }

  async request<T>(path: string, input: RequestOptions = {}): Promise<T> {
    // Resolve the Idempotency-Key once, so the 401 retry below reuses it.
    const opts: RequestOptions = {
      ...input,
      idempotencyKey: input.idempotencyKey === true ? randomUUID() : input.idempotencyKey,
    };
    const key = typeof opts.idempotencyKey === "string" ? opts.idempotencyKey : undefined;
    const res = await this.send(path, opts, this.tokens.access(), key);
    if (res.status === 401 && !opts.anonymous) {
      // Access token expired: refresh once, then retry the same request with the same Idempotency-Key.
      const fresh = await this.tokens.refresh();
      if (fresh) {
        const retry = await this.send(path, opts, fresh, key);
        return this.parse<T>(retry);
      }
    }
    return this.parse<T>(res);
  }

  /** Raw bytes for file downloads (PDF, ICS, JSON export). */
  async download(path: string, query?: RequestOptions["query"]): Promise<{ url: string; headers: Record<string, string> }> {
    const token = this.tokens.access();
    return { url: this.url(path, query), headers: token ? { authorization: `Bearer ${token}` } : {} };
  }

  private async send(path: string, opts: RequestOptions, token: string | null, key?: string): Promise<Response> {
    const headers: Record<string, string> = { accept: "application/json", ...opts.headers };
    if (opts.body !== undefined) headers["content-type"] = "application/json";
    if (token && !opts.anonymous) headers.authorization = `Bearer ${token}`;
    if (key) headers["idempotency-key"] = key;
    if (opts.ifMatch !== undefined) headers["if-match"] = `"v${opts.ifMatch}"`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 15_000);
      const onAbort = () => controller.abort();
      opts.signal?.addEventListener("abort", onAbort);
      try {
        return await this.fetchFn(this.url(path, opts.query), {
          method: opts.method ?? "GET",
          headers,
          body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
        opts.signal?.removeEventListener("abort", onAbort);
      }
    } catch {
      throw offlineError();
    }
  }

  private async parse<T>(res: Response): Promise<T> {
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    const body = text ? safeJson(text) : undefined;
    if (!res.ok) throw toApiError(res.status, body);
    return body as T;
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export { ApiError };
