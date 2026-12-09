// Encrypting the website passwords owners connect (WordPress application passwords), so the
// database only ever holds ciphertext. AES-256-GCM with a key from CONNECTOR_SECRET_KEY, which
// lives only on the server. docs/DECISIONS.md P3-22.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const keyFrom = (secret: string) => createHash("sha256").update(secret, "utf8").digest();

export class SecretError extends Error {}

export function encryptSecret(plain: string, secret: string): string {
  if (!secret) throw new SecretError("No encryption key set.");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyFrom(secret), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), ct.toString("base64")].join(":");
}

export function decryptSecret(box: string, secret: string): string {
  const [v, iv, tag, ct] = box.split(":");
  if (v !== "v1" || !iv || !tag || ct == null || !secret) throw new SecretError("Can’t read the saved password.");
  try {
    const d = createDecipheriv("aes-256-gcm", keyFrom(secret), Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(ct, "base64")), d.final()]).toString("utf8");
  } catch {
    throw new SecretError("Can’t read the saved password.");
  }
}
