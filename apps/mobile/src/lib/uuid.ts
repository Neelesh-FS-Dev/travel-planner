import * as Crypto from "expo-crypto";

/** RFC 4122 v4 id. Client-generated ids make offline creates idempotent on the server. */
export function randomUUID(): string {
  return Crypto.randomUUID();
}
