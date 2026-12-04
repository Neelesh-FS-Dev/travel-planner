import { migrate } from "drizzle-orm/postgres-js/migrator";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../config.js";
import { createDb } from "./client.js";

// Migrations run as a separate step before the API rolls out, never on app start.
export async function runMigrations(url: string) {
  const db = createDb(url, { max: 1 });
  try {
    await migrate(db, { migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)) });
  } finally {
    await db.close();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const cfg = loadConfig();
  await runMigrations(cfg.DATABASE_URL);
  console.log("migrations applied");
}
