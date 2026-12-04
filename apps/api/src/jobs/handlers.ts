import { randomBytes, randomUUID } from "node:crypto";
import { and, eq, isNotNull } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { users } from "../db/schema.js";
import type { KV } from "../kv.js";
import { userExport } from "../services/export.js";
import type { JobHandler, JobName } from "./runner.js";

export interface JobRecord {
  id: string;
  kind: "export" | "account_deletion";
  userId: string;
  status: "queued" | "running" | "ready" | "failed" | "scheduled";
  url?: string | null;
  expiresAt?: string | null;
  scheduledFor?: string | null;
  downloadToken?: string;
}

export const EXPORT_TTL_SECONDS = 24 * 3600;
export const DELETION_DELAY_MS = 30 * 86_400_000;

export const jobKey = (id: string) => `job:${id}`;

export async function saveJob(kv: KV, rec: JobRecord, ttlSeconds = EXPORT_TTL_SECONDS) {
  await kv.set(jobKey(rec.id), JSON.stringify(rec), ttlSeconds);
}

export async function loadJob(kv: KV, id: string): Promise<JobRecord | null> {
  const raw = await kv.get(jobKey(id));
  return raw ? (JSON.parse(raw) as JobRecord) : null;
}

export function publicJob(rec: JobRecord) {
  const { downloadToken: _t, ...rest } = rec;
  return rest;
}

/** Worker-side handlers. Used by the BullMQ worker and by the inline runner. */
export function createJobHandler(deps: { db: Db; kv: KV; publicBase: string }): JobHandler {
  return async (name: JobName, data: Record<string, string>) => {
    if (name === "export") return runExport(deps, data.jobId, data.userId);
    if (name === "hard_delete") return hardDeleteUser(deps.db, data.userId);
    throw new Error(`unknown job ${name satisfies never}`);
  };
}

async function runExport(deps: { db: Db; kv: KV; publicBase: string }, jobId: string, userId: string) {
  const rec = await loadJob(deps.kv, jobId);
  if (!rec) return;
  await saveJob(deps.kv, { ...rec, status: "running" });
  try {
    const bundle = await userExport(deps.db, userId);
    await deps.kv.set(`export:${jobId}`, JSON.stringify(bundle), EXPORT_TTL_SECONDS);
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + EXPORT_TTL_SECONDS * 1000).toISOString();
    await saveJob(deps.kv, {
      ...rec,
      status: "ready",
      downloadToken: token,
      expiresAt,
      url: `${deps.publicBase}/v1/me/export/${jobId}/download?token=${token}`,
    });
  } catch {
    await saveJob(deps.kv, { ...rec, status: "failed" });
  }
}

/** Hard-deletes a soft-deleted account. Cascades remove trips, items, identities and tokens. */
export async function hardDeleteUser(db: Db, userId: string): Promise<void> {
  await db.delete(users).where(and(eq(users.id, userId), isNotNull(users.deletedAt)));
}

export const newJobId = () => randomUUID();
