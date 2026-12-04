// Offline-first data engine: server cache + outbox. Screens read the composed view and write through `enqueue`.
import type { ApiClient } from "./api";
import { composeTrip } from "./itinerary";
import { flush, type FlushReport, type SyncResult } from "./outbox";
import { KeyValueOutbox, addIssues, type KeyValue } from "./store";
import type { FxRates, PackingView, PendingOp, TripSummary, TripView } from "./types";
import { randomUUID } from "./uuid";

type Listener = () => void;

export class Engine {
  private readonly outbox: KeyValueOutbox;
  private listeners = new Set<Listener>();
  private lastTs = 0;
  /** Bumped on every change, so useSyncExternalStore sees a stable, changing snapshot. */
  version = 0;

  constructor(private readonly api: ApiClient, private readonly kv: KeyValue) {
    this.outbox = new KeyValueOutbox(kv);
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.version += 1;
    for (const fn of this.listeners) fn();
  }

  // ---- server cache -------------------------------------------------------
  async cachedTrip(id: string): Promise<TripView | null> {
    return this.kv.get<TripView>(`trip:${id}`);
  }

  async cacheTrip(view: TripView) {
    await this.kv.set(`trip:${view.id}`, view);
  }

  async cachedPacking(tripId: string): Promise<PackingView[]> {
    return (await this.kv.get<PackingView[]>(`packing:${tripId}`)) ?? [];
  }

  async cachePacking(tripId: string, list: PackingView[]) {
    await this.kv.set(`packing:${tripId}`, list);
  }

  // ---- what the user sees: server cache + pending local changes -----------
  async composedTrip(id: string): Promise<TripView | null> {
    const server = await this.cachedTrip(id);
    if (!server) return null;
    return composeTrip(server, await this.pending(id));
  }

  async composedPacking(tripId: string): Promise<PackingView[]> {
    const pending = (await this.pending(tripId)).filter((o) => o.entity === "packing");
    let list = await this.cachedPacking(tripId);
    for (const op of pending.sort((a, b) => a.createdAt - b.createdAt)) {
      if (op.kind === "create") {
        if (!list.some((p) => p.id === op.id)) list = [...list, { id: op.id, label: String(op.payload?.label ?? ""), checked: false, position: `${list.length}`, version: 0 }];
      } else if (op.kind === "delete") {
        list = list.filter((p) => p.id !== op.id);
      } else {
        list = list.map((p) => (p.id === op.id ? { ...p, ...(op.payload as Partial<PackingView>), version: op.baseVersion + 1 } : p));
      }
    }
    return list;
  }

  async pending(tripId?: string): Promise<PendingOp[]> {
    const all = await this.outbox.all();
    return tripId ? all.filter((o) => o.tripId === tripId) : all;
  }

  // ---- writes --------------------------------------------------------------
  /**
   * Queues a change. The base version is what the user currently sees, so a later op is
   * compared against the version it was made on (see docs/data-model.md, conflict rules).
   */
  async enqueue(input: { tripId: string; kind: PendingOp["kind"]; entity: PendingOp["entity"]; id: string; baseVersion?: number; payload?: Record<string, unknown> }): Promise<PendingOp> {
    const createdAt = Math.max(Date.now(), this.lastTs + 1);
    this.lastTs = createdAt;
    const op: PendingOp = {
      opId: randomUUID(),
      tripId: input.tripId,
      kind: input.kind,
      entity: input.entity,
      id: input.id,
      baseVersion: input.baseVersion ?? 0,
      payload: input.payload,
      createdAt,
      attempts: 0,
    };
    await this.outbox.put(op);
    this.emit();
    return op;
  }

  // ---- sync ----------------------------------------------------------------
  private chain: Promise<unknown> = Promise.resolve();

  /** Flushes run one at a time, so the same op is never sent twice by overlapping calls. */
  flush(tripId?: string): Promise<FlushReport> {
    const run = this.chain.then(() => this.doFlush(tripId));
    this.chain = run.catch(() => undefined);
    return run;
  }

  /** Queues a change and tries to send it now. Offline, it simply stays queued. */
  async write(input: Parameters<Engine["enqueue"]>[0]): Promise<PendingOp> {
    const op = await this.enqueue(input);
    void this.flush(input.tripId).catch(() => undefined);
    return op;
  }

  private async doFlush(tripId?: string): Promise<FlushReport> {
    const transport = {
      sync: (trip: string, ops: PendingOp[]) =>
        this.api.request<{ results: SyncResult[] }>(`/trips/${trip}/sync`, {
          method: "POST",
          body: { ops: ops.map(({ opId, kind, entity, id, baseVersion, payload }) => ({ opId, kind, entity, id, baseVersion, payload })) },
        }),
    };
    const report = await flush(this.outbox, transport, { tripId });
    await addIssues(this.kv, report.issues);
    // Applied ops are removed from the outbox, so the cache must catch up before the screen re-reads it.
    if (tripId && report.applied.length > 0) {
      await this.refreshTrip(tripId).catch(() => undefined);
      await this.refreshPacking(tripId).catch(() => undefined);
    }
    this.emit();
    return report;
  }

  /** FX rates for a base currency. Offline, the last saved rates are returned (they carry their date). */
  async fxRates(base: string): Promise<FxRates> {
    try {
      const r = await this.api.request<FxRates>("/money/rates", { query: { base } });
      await this.kv.set(`rates:${base}`, r);
      return r;
    } catch (err) {
      const saved = await this.kv.get<FxRates>(`rates:${base}`);
      if (saved) return saved;
      throw err;
    }
  }

  async cachedTrips(): Promise<TripSummary[]> {
    return (await this.kv.get<TripSummary[]>("trips")) ?? [];
  }

  async refreshTrips(): Promise<TripSummary[]> {
    const res = await this.api.request<{ data: TripSummary[] }>("/trips", { query: { status: "all" } });
    await this.kv.set("trips", res.data);
    this.emit();
    return res.data;
  }

  async refreshPacking(tripId: string): Promise<PackingView[]> {
    const res = await this.api.request<{ data: PackingView[] }>(`/trips/${tripId}/packing`);
    await this.cachePacking(tripId, res.data);
    this.emit();
    return res.data;
  }

  async refreshTrip(id: string): Promise<TripView> {
    const view = await this.api.request<TripView>(`/trips/${id}`);
    await this.cacheTrip(view);
    this.emit();
    return view;
  }

  async issues() {
    return (await this.kv.get<import("./types").SyncIssue[]>("sync-issues")) ?? [];
  }
}
