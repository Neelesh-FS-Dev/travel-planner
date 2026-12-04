import { randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { magicLinks } from "../db/schema.js";
import { sha256 } from "../http.js";
import { unauthorized } from "../errors.js";
import type { Mailer } from "./mailer.js";

export const MAGIC_LINK_TTL_MS = 15 * 60_000;

/** Creates a single-use token, stores only its hash, and emails the raw token. */
export async function createMagicLink(db: Db, mailer: Mailer, linkBase: string, email: string): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  await db.insert(magicLinks).values({ email, tokenHash: sha256(token), expiresAt: new Date(Date.now() + MAGIC_LINK_TTL_MS) });
  const link = `${linkBase}?token=${encodeURIComponent(token)}`;
  await mailer.send({ to: email, subject: "Your sign-in link", text: `Sign in within 15 minutes:\n${link}\n\nIf you did not ask for this, ignore this email.` });
}

/** Consumes a token atomically. Returns the email it was issued for. */
export async function consumeMagicLink(db: Db, token: string): Promise<string> {
  const [row] = await db
    .update(magicLinks)
    .set({ usedAt: new Date() })
    .where(and(eq(magicLinks.tokenHash, sha256(token)), isNull(magicLinks.usedAt), gt(magicLinks.expiresAt, new Date())))
    .returning({ email: magicLinks.email });
  if (!row) throw unauthorized("sign-in link is invalid or has expired");
  return row.email;
}
