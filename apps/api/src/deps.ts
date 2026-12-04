import type { JWTVerifyGetKey } from "jose";
import type { Config } from "./config.js";
import type { Db } from "./db/client.js";
import type { KV } from "./kv.js";
import type { Mailer } from "./auth/mailer.js";
import type { SigningKeys } from "./auth/keys.js";
import type { Providers } from "./providers/registry.js";
import type { JobRunner } from "./jobs/runner.js";

export interface Deps {
  cfg: Config;
  db: Db;
  kv: KV;
  providers: Providers;
  mailer: Mailer;
  keys: SigningKeys;
  appleKeys: JWTVerifyGetKey;
  googleKeys: JWTVerifyGetKey;
  jobs: JobRunner;
  fetch?: typeof fetch;
}
