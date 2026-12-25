import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

// AES-256-GCM for the stored Google token, keyed from the Google client secret and bound to one user id.
// shortcut: replacing the client secret means everyone reconnects Gmail; add a separate key if that ever hurts.
const keyOf = (secret: string) => Buffer.from(hkdfSync("sha256", secret, "", "valette gmail token", 32));

export function seal(text: string, secret: string, userId: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyOf(secret), iv).setAAD(Buffer.from(userId));
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}

/** Throws when the secret, the user or the text doesn't match. */
export function open(sealed: string, secret: string, userId: string): string {
  const b = Buffer.from(sealed, "base64url");
  const d = createDecipheriv("aes-256-gcm", keyOf(secret), b.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(userId)).setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}
