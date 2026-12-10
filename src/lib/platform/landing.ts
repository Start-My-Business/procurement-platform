import "server-only";
import { claimVisitorAudit } from "@/lib/audit/claim";
import { claimVisitorConcierge } from "@/lib/concierge/run";
import { claimPracticeInvite } from "@/lib/practice/run";
import type { Session } from "@/lib/session";
import { claimVisitorJourney } from "@/lib/toolkit/visitor";
import { homeFor, safeNext, startFor } from "./domain";
import { takeHeldStage } from "./front-door";
import { getPlatformRepo } from "./repo";
import { welcomeNewSupplier } from "./supplier-onboarding";

/**
 * The page a signed-in person should land on, doing any first-visit work on the way:
 * saving a front-door answer given before sign-up, bringing across the health audit (with its
 * evidence, website connection and fixes), concierge plan and startup roadmap made without an account, and
 * welcoming a new supplier. With `next` (e.g. the order they were about to place, P3-28), that's
 * where they go once the work is done.
 *
 * Server Actions must redirect straight to this page, never to /home: /home is a Route
 * Handler, and redirecting an action there leaves the browser's address on /home, so the
 * next form submitted would post to it and fail.
 */
export async function landingFor(session: Session, next?: unknown): Promise<string> {
  const repo = await getPlatformRepo(session);
  const wanted = safeNext(next, "");
  const goTo = wanted && wanted !== "/home" ? wanted : null;

  if (session.orgType === "customer") {
    const profile = await repo.getCustomerProfile();
    // Anything made without an account comes with them (docs/DECISIONS.md P3-2, P3-28, P4-2, P6-2).
    // The concierge first: the audit claim forgets the browser key they share.
    // A client joining through their accountant's link (P7-3): credited to the practice, with
    // the health check the practice ran.
    const referred = await claimPracticeInvite(session);
    const concierge = await claimVisitorConcierge(session);
    const audit = (await claimVisitorAudit(session)) || Boolean(referred?.moved);
    const journey = await claimVisitorJourney(session);
    const held = await takeHeldStage();
    const told = concierge?.stage ? (concierge.stage === "new" ? "new" : "trading") : null;
    if (!profile?.stage && (audit || referred || journey || held || told)) await repo.setBusinessStage(held ?? (audit || referred ? "trading" : journey ? "new" : told ?? "trading"));
    if (goTo) return goTo;
    if (audit) return "/health-audit/results";
    if (journey) return "/toolkit";
    if (concierge) return "/concierge/plan";
    if (!profile?.stage) return held ? startFor(held) : homeFor("customer", null);
    return homeFor("customer", profile.stage);
  }

  if (session.orgType === "supplier") {
    const entry = await repo.getOwnSupplier();
    if (entry && !entry.approved) await welcomeNewSupplier(session, repo, entry);
  }
  return goTo ?? homeFor(session.orgType, null);
}
