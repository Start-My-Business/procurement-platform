import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "./crypto";

describe("connector secrets", () => {
  it("round-trips, with a fresh nonce each time", () => {
    const a = encryptSecret("abcd efgh ijkl mnop", "key-1");
    expect(a).toMatch(/^v1:/);
    expect(a).not.toContain("abcd");
    expect(encryptSecret("abcd efgh ijkl mnop", "key-1")).not.toBe(a);
    expect(decryptSecret(a, "key-1")).toBe("abcd efgh ijkl mnop");
  });
  it("refuses the wrong key, tampering and a missing key", () => {
    const a = encryptSecret("secret", "key-1");
    expect(() => decryptSecret(a, "key-2")).toThrow(/Can’t read/);
    const [v, iv, tag, ct] = a.split(":");
    const flipped = Buffer.from(ct, "base64");
    flipped[0] ^= 1;
    expect(() => decryptSecret([v, iv, tag, flipped.toString("base64")].join(":"), "key-1")).toThrow(/Can’t read/);
    expect(() => encryptSecret("x", "")).toThrow(/No encryption key/);
  });
});
