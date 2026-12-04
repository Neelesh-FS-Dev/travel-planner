// Local persistence. Production uses SQLite (expo-sqlite); tests use the in-memory store.
import type { PendingOp, SyncIssue } from "./types";
import type { OutboxStore } from "./outbox";

export interface KeyValue {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
}

export class MemoryKeyValue implements KeyValue {
  private map = new Map<string, string>();
  async get<T>(key: string) {
    const v = this.map.get(key);
    return v === undefined ? null : (JSON.parse(v) as T);
  }
  async set(key: string, value: unknown) {
    this.map.set(key, JSON.stringify(value));
  }
  async del(key: string) {
    this.map.delete(key);
  }
}

export class KeyValueOutbox implements OutboxStore {
  constructor(private readonly kv: KeyValue) {}
  private async load(): Promise<PendingOp[]> {
    return (await this.kv.get<PendingOp[]>("outbox")) ?? [];
  }
  async all() {
    return this.load();
  }
  async put(op: PendingOp) {
    const ops = await this.load();
    const i = ops.findIndex((o) => o.opId === op.opId);
    if (i >= 0) ops[i] = op;
    else ops.push(op);
    await this.kv.set("outbox", ops);
  }
  async remove(opId: string) {
    await this.kv.set("outbox", (await this.load()).filter((o) => o.opId !== opId));
  }
}

export async function addIssues(kv: KeyValue, issues: SyncIssue[]) {
  if (!issues.length) return;
  const existing = (await kv.get<SyncIssue[]>("sync-issues")) ?? [];
  await kv.set("sync-issues", [...existing, ...issues].slice(-50));
}
