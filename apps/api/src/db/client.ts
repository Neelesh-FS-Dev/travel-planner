import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.js";

export type Db = ReturnType<typeof createDb>;

export function createDb(url: string, opts: { max?: number } = {}) {
  const sql = postgres(url, { max: opts.max ?? 10, idle_timeout: 20, connect_timeout: 5, prepare: true });
  return Object.assign(drizzle(sql, { schema }), { close: () => sql.end({ timeout: 5 }) });
}
