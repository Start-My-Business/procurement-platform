import "server-only";
// Connecting the owner's WordPress, two ways (docs/DECISIONS.md P3-22, P3-25):
//   1. one click: WordPress's own "Authorise application" screen, for owners signed in to it;
//   2. pasting an application password they created.
// Both end in saveConnection(): same site as the audit, limited attempts, the login checked
// against WordPress, the password encrypted before it's stored.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { env, isDemoMode } from "@/lib/env";
import { ActionError } from "@/lib/procurement/errors";
import { encryptSecret } from "./crypto";
import { RATE_LIMITS } from "./domain";
import { canConnectWebsites } from "./fixes";
import type { AuditRepo } from "./repo";
import { WebsiteError } from "./website";
import { discoverApi, normaliseSite, sameSite, verifyWp, WpError } from "./wordpress";

export const CALLBACK_PATH = "/health-audit/deepen/website/callback";
const COOKIE = "smb_wp_auth";

/** The site from the business's latest audit, as an HTTPS address. */
export async function auditedSite(repo: AuditRepo): Promise<string> {
  if (!canConnectWebsites()) throw new ActionError("Connecting a website isn’t turned on yet. SMB staff need to set CONNECTOR_SECRET_KEY.");
  if (!(await repo.consent())?.granted) throw new ActionError("Agree to the data notice before connecting your website.");
  const latest = await repo.latest();
  if (!latest?.website) throw new ActionError("Run the audit with your website address first.");
  try {
    return normaliseSite(new URL(latest.website).origin.replace(/^http:/, "https:"));
  } catch {
    throw new ActionError("Your audit’s website address can’t be connected.");
  }
}

const why = (e: unknown): never => {
  if (e instanceof WpError || e instanceof WebsiteError || e instanceof ActionError) throw new ActionError(e.message);
  if ((e as { code?: string })?.code) throw new ActionError("We couldn’t reach that website. Check the address.");
  throw e;
};

/** Check the login with WordPress and save it, encrypted. Returns the WordPress user's name. */
export async function saveConnection(repo: AuditRepo, c: { site: string; api?: string; username: string; password: string }): Promise<string> {
  const site = await auditedSite(repo);
  if (!sameSite(c.site, site)) throw new ActionError(`Connect the website from your audit (${new URL(site).hostname}).`);
  // Each attempt sends a password to a website: limit them, so nobody can use us to guess one.
  const subject = createHash("sha256").update(`wp-connect:${repo.ownerTag}`).digest("hex");
  if (!(await repo.rateLimit("wp_connect", subject, RATE_LIMITS.wpConnect, 3600))) throw new ActionError("Too many attempts. Try again in an hour.");
  if (isDemoMode) {
    const wpUser = `${c.username} (demo)`;
    await repo.connectWebsite({ siteUrl: site, apiUrl: `${site}/wp-json/`, username: c.username, wpUser }, "");
    return wpUser;
  }
  try {
    const api = c.api && sameSite(c.api, site) && c.api.startsWith("https://") ? c.api : await discoverApi(site);
    const wpUser = await verifyWp({ site, api, username: c.username, password: c.password });
    await repo.connectWebsite({ siteUrl: site, apiUrl: api, username: c.username, wpUser }, encryptSecret(c.password, env.connectorSecretKey));
    return wpUser;
  } catch (e) {
    return why(e);
  }
}

// ---------- the one-click flow's state ----------
/** owner: the repo's ownerTag (a business or a visitor), so only whoever started it can finish it. */
type Pending = { state: string; owner: string; site: string; api: string; popup: boolean };

/** Remember who started a one-click connection, for 15 minutes, in an httpOnly cookie. */
export async function rememberPending(p: Omit<Pending, "state">, secure: boolean): Promise<string> {
  const state = randomBytes(24).toString("base64url");
  (await cookies()).set(COOKIE, Buffer.from(JSON.stringify({ ...p, state })).toString("base64url"), {
    httpOnly: true, secure, sameSite: "lax", path: CALLBACK_PATH, maxAge: 15 * 60,
  });
  return state;
}

/** The pending connection, if this answer matches it. Always forgets it: each state works once. */
export async function takePending(state: string | null, owner: string): Promise<Pending | null> {
  const jar = await cookies();
  const raw = jar.get(COOKIE)?.value;
  jar.delete({ name: COOKIE, path: CALLBACK_PATH });
  if (!raw || !state) return null;
  try {
    const p = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Pending;
    const a = Buffer.from(p.state);
    const b = Buffer.from(state);
    return a.length === b.length && timingSafeEqual(a, b) && p.owner === owner ? p : null;
  } catch {
    return null;
  }
}
