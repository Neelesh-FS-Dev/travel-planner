// Background worker process: consumes BullMQ jobs (exports, scheduled account deletion).
import { loadConfig } from "./config.js";
import { createDb } from "./db/client.js";
import { createKV } from "./kv.js";
import { startWorker } from "./jobs/bullmq.js";
import { createJobHandler } from "./jobs/handlers.js";
import { initSentry, flushSentry } from "./sentry.js";

const cfg = loadConfig();
initSentry(cfg.SENTRY_DSN, cfg.NODE_ENV);
const db = createDb(cfg.DATABASE_URL, { max: 5 });
const kv = createKV(cfg.KV_DRIVER, cfg.REDIS_URL);
const worker = startWorker(cfg.REDIS_URL, createJobHandler({ db, kv, publicBase: cfg.PUBLIC_BASE_URL }));
worker.on("failed", (job, err) => console.error(JSON.stringify({ msg: "job failed", job: job?.name, id: job?.id, err: err.message })));

async function shutdown() {
  await worker.close();
  await db.close();
  await kv.close();
  await flushSentry();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
console.log("worker started");
