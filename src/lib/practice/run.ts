import "server-only";
// Server-side work for the accountant portal: invitation links, the Companies House match for an
// import, the batch health check, and bringing a client's invitation across when they join.
import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { getCompany, isCompaniesHouseLive, searchCompanies } from "@/lib/audit/companies-house";
import { runAudit } from "@/lib/audit/run";
import { env } from "@/lib/env";
import type { Session } from "@/lib/session";
import { batchFor, isToken, type ImportRow } from "./domain";
import { getInviteRepo, getPracticeRepo, hashToken } from "./repo";

/** A random link token (43 characters) and the hash the database keeps. */
export function newToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}
export const clientLink = (token: string) => `${env.appUrl}/invite/${token}`;
export const accountantLink = (token: string) => `${env.appUrl}/join/accountant?invite=${token}`;

// ---------- Companies House, for the import preview ----------
/** Numbers looked up per preview, to stay well inside Companies House's limit (600 calls in 5 minutes). Placeholder (P7-6). */
export const CH_PREVIEW_MAX = 100;

export type ChMatch = { name: string; status: string | null; sample: boolean; foundByName?: boolean } | null;
export type PreviewRow = ImportRow & { ch: ChMatch; chChecked: boolean };

const simple = (s: string) => s.toLowerCase().replace(/\b(ltd|limited|llp|plc)\b\.?/g, "").replace(/[^a-z0-9]+/g, "");

async function pool<T, R>(items: T[], size: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    })
  );
  return out;
}

/**
 * The name and status Companies House holds for each number. A row without a number gets one
 * only if Companies House has exactly one company with exactly that name (never from sample data).
 */
export async function matchCompanies(rows: ImportRow[]): Promise<PreviewRow[]> {
  const live = isCompaniesHouseLive();
  let budget = CH_PREVIEW_MAX;
  return pool(rows, 5, async (r): Promise<PreviewRow> => {
    if (budget <= 0) return { ...r, ch: null, chChecked: false };
    budget--;
    try {
      if (r.companyNumber) {
        const [hit] = await searchCompanies(r.companyNumber);
        const ok = hit && hit.number === r.companyNumber;
        return { ...r, ch: ok ? { name: hit.name, status: hit.status, sample: !live } : null, chChecked: true };
      }
      if (!live) return { ...r, ch: null, chChecked: false };
      const hits = (await searchCompanies(r.name)).filter((h) => simple(h.name) === simple(r.name));
      if (hits.length === 1) return { ...r, companyNumber: hits[0].number, ch: { name: hits[0].name, status: hits[0].status, sample: false, foundByName: true }, chChecked: true };
      return { ...r, ch: null, chChecked: true };
    } catch {
      return { ...r, ch: null, chChecked: false };
    }
  });
}

// ---------- The batch health check ----------
export type BatchResult = { checked: string[]; failed: string[]; noConsent: number; noNumber: number; elsewhere: number; joined: number; later: number };

/** Runs the health check for the selected clients who've agreed. Everyone else is skipped, and counted. */
export async function runClientChecks(session: Session, ids: string[]): Promise<BatchResult> {
  const repo = await getPracticeRepo(session);
  const wanted = new Set(ids);
  const b = batchFor((await repo.listClients()).filter((c) => wanted.has(c.id)));
  const checked: string[] = [];
  const failed: string[] = [];
  await pool(b.run, 3, async (c) => {
    try {
      const company = await getCompany(c.companyNumber!);
      if (!company) {
        failed.push(`${c.name} (not found at Companies House)`);
        return;
      }
      const audit = await runAudit({ company, website: c.website, evidence: [], previous: [] });
      await repo.saveAudit(c.id, audit);
      checked.push(c.name);
    } catch (e) {
      console.error("practice health check failed", c.id, e);
      failed.push(c.name);
    }
  });
  return { checked, failed, noConsent: b.noConsent.length, noNumber: b.noNumber.length, elsewhere: b.elsewhere.length, joined: b.joined.length, later: b.later.length };
}

// ---------- The client joins through their link ----------
const INVITE_COOKIE = "smb_practice_invite";

/** Remember the client's link while they sign up. Only in a Server Action. */
export async function holdPracticeInvite(token: string) {
  (await cookies()).set(INVITE_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 });
}

/**
 * After sign-up: credit the new business to the practice and bring in its health check. Only
 * where cookies can be changed. Null if there was no invitation, or it couldn't be used.
 */
export async function claimPracticeInvite(session: Session): Promise<{ moved: boolean; practice: string } | null> {
  if (session.orgType !== "customer") return null;
  const jar = await cookies();
  const token = jar.get(INVITE_COOKIE)?.value;
  if (!token) return null;
  jar.delete(INVITE_COOKIE);
  if (!isToken(token)) return null;
  try {
    return await (await getInviteRepo()).claim(token, session);
  } catch (e) {
    console.error("couldn't claim the practice invitation", e);
    return null;
  }
}
