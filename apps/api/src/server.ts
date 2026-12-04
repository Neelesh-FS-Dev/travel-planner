import "./tracing.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db/client.js";
import { createKV } from "./kv.js";
import { createProviders } from "./providers/registry.js";
import { ConsoleMailer, WebhookMailer } from "./auth/mailer.js";
import { loadSigningKeys } from "./auth/keys.js";
import { appleKeys, googleKeys } from "./auth/identity.js";
import { InlineJobRunner } from "./jobs/runner.js";
import { BullJobRunner } from "./jobs/bullmq.js";
import { createJobHandler } from "./jobs/handlers.js";
import { initSentry, flushSentry } from "./sentry.js";
import { buildApp } from "./app.js";
import type { Deps } from "./deps.js";

const cfg = loadConfig();
initSentry(cfg.SENTRY_DSN, cfg.NODE_ENV);

const db = createDb(cfg.DATABASE_URL);
const kv = createKV(cfg.KV_DRIVER, cfg.REDIS_URL);
const handler = createJobHandler({ db, kv, publicBase: cfg.PUBLIC_BASE_URL });
const jobs = cfg.JOBS_DRIVER === "bullmq" ? new BullJobRunner(cfg.REDIS_URL) : new InlineJobRunner(handler);
const mailer = cfg.MAIL_WEBHOOK_URL && cfg.MAIL_WEBHOOK_TOKEN ? new WebhookMailer(cfg.MAIL_WEBHOOK_URL, cfg.MAIL_WEBHOOK_TOKEN) : new ConsoleMailer();

const deps: Deps = {
  cfg,
  db,
  kv,
  providers: createProviders(cfg, { fetch: globalThis.fetch, kv }),
  mailer,
  keys: loadSigningKeys(cfg.JWT_PRIVATE_KEY_B64),
  appleKeys,
  googleKeys,
  jobs,
};

const app = await buildApp(deps);

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, "shutting down");
  const force = setTimeout(() => process.exit(1), 10_000);
  force.unref();
  try {
    await app.close(); // stops accepting, waits for in-flight requests, runs onClose hooks
    await db.close();
    await kv.close();
    await flushSentry();
    process.exit(0);
  } catch (err) {
    app.log.error({ err }, "error during shutdown");
    process.exit(1);
  }
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

await app.listen({ port: cfg.PORT, host: cfg.HOST });
