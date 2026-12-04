import { z } from "zod";

const bool = z.enum(["true", "false"]).transform((v) => v === "true");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(8080),
  HOST: z.string().default("0.0.0.0"),
  PUBLIC_BASE_URL: z.string().url().default("http://localhost:8080"),
  DATABASE_URL: z.string().default("postgres://postgres@localhost:5432/travel_dev"),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  // "memory" keeps rate limits and cache in-process (dev and tests only).
  KV_DRIVER: z.enum(["redis", "memory"]).default("redis"),
  CORS_ORIGINS: z.string().default(""),
  // Deep link opened by the magic-link email, e.g. travelplanner://auth/magic
  MAGIC_LINK_BASE: z.string().default("travelplanner://auth/magic"),
  // Transactional mail relay (required in production). See auth/mailer.ts.
  MAIL_WEBHOOK_URL: z.string().url().optional(),
  MAIL_WEBHOOK_TOKEN: z.string().optional(),
  // "inline" runs jobs in-process (dev/test). Production must use BullMQ workers.
  JOBS_DRIVER: z.enum(["inline", "bullmq"]).default("inline"),
  TRUST_PROXY: bool.default("false"),
  // Access-token signing key (Ed25519 private key, PKCS#8 PEM, base64-encoded). Generated in dev/test when unset.
  JWT_PRIVATE_KEY_B64: z.string().optional(),
  APPLE_CLIENT_ID: z.string().default("com.example.travelplanner"),
  GOOGLE_CLIENT_IDS: z.string().default(""),
  // Provider keys: server-side only, never sent to the app.
  GOOGLE_MAPS_API_KEY: z.string().optional(),
  PLACES_PROVIDER: z.enum(["google", "osm", "fake"]).default("fake"),
  WEATHER_PROVIDER: z.enum(["open-meteo", "fake"]).default("fake"),
  OPEN_METEO_API_KEY: z.string().optional(),
  FX_PROVIDER: z.enum(["frankfurter", "fake"]).default("fake"),
  ROUTES_PROVIDER: z.enum(["google", "fake"]).default("fake"),
  DAILY_QUOTA_GOOGLE_PLACES: z.coerce.number().int().default(10000),
  DAILY_QUOTA_GOOGLE_ROUTES: z.coerce.number().int().default(10000),
  DAILY_QUOTA_OPEN_METEO: z.coerce.number().int().default(10000),
  ENABLE_RATE_LIMIT: bool.default("true"),
  SENTRY_DSN: z.string().optional(),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid configuration: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  }
  const cfg = parsed.data;
  if (cfg.NODE_ENV === "production") {
    if (!cfg.JWT_PRIVATE_KEY_B64) throw new Error("JWT_PRIVATE_KEY_B64 is required in production");
    if (cfg.KV_DRIVER === "memory") throw new Error("KV_DRIVER=memory is not allowed in production");
    if (!cfg.MAIL_WEBHOOK_URL || !cfg.MAIL_WEBHOOK_TOKEN) throw new Error("MAIL_WEBHOOK_URL and MAIL_WEBHOOK_TOKEN are required in production");
    if (cfg.JOBS_DRIVER !== "bullmq") throw new Error("JOBS_DRIVER must be bullmq in production");
  }
  return cfg;
}
