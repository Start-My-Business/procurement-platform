import "server-only";
// Whose roadmap this is: a signed-in business (saved to the account), or a signed-out visitor
// (kept in an httpOnly cookie for 12 months after their last visit, renewed by src/proxy.ts; brought
// into the business when they first order through SMB: docs/DECISIONS.md P4-2, P3-28).
import { cookies } from "next/headers";
import { VISITOR_AUDIT_DAYS } from "@/lib/audit/domain";
import { getSession, type Session } from "@/lib/session";
import { getJourneyRepo, JourneySchema, type Journey } from "./repo";
import type { RoadmapLink } from "./domain";

export const ROADMAP_COOKIE = "smb_roadmap";
const MAX_AGE = 60 * 60 * 24 * VISITOR_AUDIT_DAYS;

async function readCookie(): Promise<Journey | null> {
  const raw = (await cookies()).get(ROADMAP_COOKIE)?.value;
  if (!raw || raw.length > 3800) return null;
  try {
    const parsed = JourneySchema.safeParse(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
async function writeCookie(j: Journey) {
  const value = Buffer.from(JSON.stringify(JourneySchema.parse(j))).toString("base64url");
  (await cookies()).set(ROADMAP_COOKIE, value, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: MAX_AGE });
}
async function clearCookie() {
  (await cookies()).delete(ROADMAP_COOKIE);
}

/** The visitor's roadmap, if they made one before signing up. */
export const peekVisitorJourney = readCookie;

export type Toolkit = {
  session: Session | null;
  /** Signed in as a supplier or staff: no roadmap of their own. */
  notForYou: boolean;
  journey: Journey | null;
  links: RoadmapLink[];
  /** Server Actions only (writes cookies). */
  save(j: Journey): Promise<void>;
  reset(): Promise<void>;
};

export async function toolkit(): Promise<Toolkit> {
  const session = await getSession();
  if (session && session.orgType !== "customer") {
    const no = async () => undefined;
    return { session, notForYou: true, journey: null, links: [], save: no, reset: no };
  }
  if (session) {
    const repo = await getJourneyRepo(session);
    const [journey, links] = await Promise.all([repo.get(), repo.links()]);
    return { session, notForYou: false, journey, links, save: (j) => repo.save(j), reset: () => repo.reset() };
  }
  return { session: null, notForYou: false, journey: await readCookie(), links: [], save: writeCookie, reset: clearCookie };
}

/**
 * On signing in: if the visitor built a roadmap first and the business doesn't have one yet,
 * save it to the account. The cookie is cleared either way once a business has a roadmap.
 * Never fails sign-in.
 */
export async function claimVisitorJourney(session: Session): Promise<boolean> {
  try {
    if (session.orgType !== "customer") return false;
    const j = await readCookie();
    if (!j) return false;
    const repo = await getJourneyRepo(session);
    const claimed = !(await repo.get());
    if (claimed) await repo.save(j);
    await clearCookie();
    return claimed;
  } catch (e) {
    console.error("couldn't claim the visitor's roadmap", e);
    return false;
  }
}
