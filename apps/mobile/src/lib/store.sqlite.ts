// SQLite key-value store for offline data (expo-sqlite). One table, JSON values.
// shortcut: the outbox is stored as one JSON value; move to a row per op when queues routinely exceed ~1,000 ops.
import * as SQLite from "expo-sqlite";
import type { KeyValue } from "./store";

export async function openKeyValue(name = "travel-planner.db"): Promise<KeyValue> {
  const db = await SQLite.openDatabaseAsync(name);
  await db.execAsync("PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL, updated_at INTEGER NOT NULL);");
  return {
    async get<T>(key: string) {
      const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM kv WHERE key = ?", key);
      return row ? (JSON.parse(row.value) as T) : null;
    },
    async set(key: string, value: unknown) {
      await db.runAsync("INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", key, JSON.stringify(value), Date.now());
    },
    async del(key: string) {
      await db.runAsync("DELETE FROM kv WHERE key = ?", key);
    },
  };
}
