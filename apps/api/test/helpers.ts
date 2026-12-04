import { generateKeyPairSync, randomUUID } from "node:crypto";
import { SignJWT, exportJWK, type JWTVerifyGetKey, type KeyLike } from "jose";
import { sql } from "drizzle-orm";
import { loadConfig, type Config } from "../src/config.js";
import { createDb, type Db } from "../src/db/client.js";
import { MemoryKV, type KV } from "../src/kv.js";
import { createProviders } from "../src/providers/registry.js";
import { MemoryMailer } from "../src/auth/mailer.js";
import { loadSigningKeys } from "../src/auth/keys.js";
import { InlineJobRunner } from "../src/jobs/runner.js";
import { createJobHandler } from "../src/jobs/handlers.js";
import { buildApp } from "../src/app.js";
import type { Deps } from "../src/deps.js";
import type { FastifyInstance } from "fastify";

export const TEST_DB = process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5432/travel_test";

// Test identity provider keys: sign id tokens locally and verify them with the public half.
const idp = generateKeyPairSync("rsa", { modulusLength: 2048 });
export const idpKeys: JWTVerifyGetKey = async () => idp.publicKey as unknown as KeyLike;

export async function signIdToken(claims: Record<string, unknown>) {
  return new SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: "test" }).setIssuedAt().setExpirationTime("10m").sign(idp.privateKey);
}

export interface TestApp {
  app: FastifyInstance;
  db: Db;
  kv: KV;
  mailer: MemoryMailer;
  deps: Deps;
  cfg: Config;
  close(): Promise<void>;
}

export async function createTestApp(overrides: Record<string, string> = {}, opts: { onRoute?: (m: string, u: string) => void } = {}): Promise<TestApp> {
  const cfg = loadConfig({
    NODE_ENV: "test",
    DATABASE_URL: TEST_DB,
    KV_DRIVER: "memory",
    PLACES_PROVIDER: "fake",
    WEATHER_PROVIDER: "fake",
    FX_PROVIDER: "fake",
    ROUTES_PROVIDER: "fake",
    LOG_LEVEL: "silent",
    PUBLIC_BASE_URL: "https://api.test",
    APPLE_CLIENT_ID: "com.test.app",
    GOOGLE_CLIENT_IDS: "google-client.test",
    ENABLE_RATE_LIMIT: "false",
    ...overrides,
  });
  const db = createDb(TEST_DB, { max: 5 });
  const kv = new MemoryKV();
  const mailer = new MemoryMailer();
  const keys = loadSigningKeys(cfg.JWT_PRIVATE_KEY_B64);
  const providers = createProviders(cfg, { fetch: globalThis.fetch, kv });
  const handler = createJobHandler({ db, kv, publicBase: cfg.PUBLIC_BASE_URL });
  const jobs = new InlineJobRunner(handler);
  const deps: Deps = { cfg, db, kv, providers, mailer, keys, appleKeys: idpKeys, googleKeys: idpKeys, jobs };
  const app = await buildApp(deps, { logger: false, onRoute: opts.onRoute });
  await app.ready();
  return {
    app,
    db,
    kv,
    mailer,
    deps,
    cfg,
    close: async () => {
      await app.close();
      await db.close();
    },
  };
}

export async function resetDb(db: Db) {
  await db.execute(sql`truncate table idempotency_keys, share_links, packing_items, items, days, trips, refresh_tokens, magic_links, auth_identities, users restart identity cascade`);
}

/** Signs in with the magic-link flow and returns a session. Each call makes a fresh user per email. */
export async function signInWithMagicLink(t: TestApp, email: string) {
  await t.app.inject({ method: "POST", url: "/v1/auth/magic-link", payload: { email } });
  const mail = t.mailer.sent[t.mailer.sent.length - 1];
  const token = new URL(mail.text.match(/https?:\/\/\S+|travelplanner:\/\/\S+/)![0].replace(/\s+$/, "")).searchParams.get("token")!;
  const res = await t.app.inject({ method: "POST", url: "/v1/auth/magic-link/verify", payload: { token } });
  if (res.statusCode !== 200) throw new Error(`verify failed: ${res.body}`);
  return res.json() as { accessToken: string; refreshToken: string; user: { id: string } };
}

export const auth = (token: string) => ({ authorization: `Bearer ${token}` });
export const idem = () => ({ "idempotency-key": randomUUID() });

export async function jwkFromKeys(keys: { publicKey: import("node:crypto").KeyObject }) {
  return exportJWK(keys.publicKey as unknown as KeyLike);
}
