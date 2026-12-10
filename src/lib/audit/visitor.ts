import "server-only";
// Who's running the audit: a signed-in business, or a signed-out visitor identified by a random
// key in an httpOnly cookie (docs/DECISIONS.md, P3-2). The database only ever sees its hash.
import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { getSession, type Session } from "@/lib/session";
import { VISITOR_AUDIT_DAYS } from "./domain";
import type { Owner } from "./repo";

export const VISITOR_COOKIE = "smb_audit";
const MAX_AGE = 60 * 60 * 24 * VISITOR_AUDIT_DAYS; // renewed on every visit (src/proxy.ts)

export async function visitorKey(): Promise<string | null> {
  const v = (await cookies()).get(VISITOR_COOKIE)?.value;
  return v && /^[A-Za-z0-9_-]{43}$/.test(v) ? v : null;
}

/** For Server Actions: the visitor's key, creating one if they don't have it yet. */
export async function ensureVisitorKey(): Promise<string> {
  const existing = await visitorKey();
  if (existing) return existing;
  const key = randomBytes(32).toString("base64url");
  (await cookies()).set(VISITOR_COOKIE, key, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: MAX_AGE });
  return key;
}

export async function forgetVisitorKey() {
  (await cookies()).delete(VISITOR_COOKIE);
}

/** Only customers have an audit; anyone else signed in is treated as not having one. */
export type AuditViewer = { session: Session | null; owner: Owner | null };

export async function auditViewer(opts: { create?: boolean } = {}): Promise<AuditViewer> {
  const session = await getSession();
  if (session) return { session, owner: session.orgType === "customer" ? { kind: "business", session } : null };
  const key = opts.create ? await ensureVisitorKey() : await visitorKey();
  return { session: null, owner: key ? { kind: "visitor", key } : null };
}

/** A hash of the caller's address, for the abuse limits. Never stored in the clear. */
export async function callerHash(): Promise<string> {
  const h = await headers();
  const ip = (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "unknown").trim();
  return createHash("sha256").update(`smb-audit:${ip}`).digest("hex");
}
