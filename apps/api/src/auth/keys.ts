import { generateKeyPairSync, createPrivateKey, createPublicKey, type KeyObject } from "node:crypto";

export interface SigningKeys {
  privateKey: KeyObject;
  publicKey: KeyObject;
}

/** Loads the Ed25519 key from base64-encoded PKCS#8 PEM. Generates an ephemeral key when unset (dev/test only). */
export function loadSigningKeys(b64?: string): SigningKeys {
  if (b64) {
    const privateKey = createPrivateKey(Buffer.from(b64, "base64").toString("utf8"));
    return { privateKey, publicKey: createPublicKey(privateKey) };
  }
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  return { privateKey, publicKey };
}
