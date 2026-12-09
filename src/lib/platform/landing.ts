import "server-only";
import { claimVisitorAudit } from "@/lib/audit/claim";
import type { Session } from "@/lib/session";
import { claimVisitorJourney } from "@/lib/toolkit/visitor";
import { homeFor, startFor } from "./domain";
import { takeHeldStage } from "./front-door";
import { getPlatformRepo } from "./repo";
import { welcomeNewSupplier } from "./supplier-onboarding";

/**
 * The page a signed-in person should land on, doing any first-visit work on the way:
 * saving a front-door answer given before sign-up, keeping a health audit run before sign-up,
 * and welcoming a new supplier.
 *
 * Server Actions must redirect straight to this page, never to /home: /home is a Route
 * Handler, and redirecting an action there leaves the browser's address on /home, so the
 * next form submitted would post to it and fail.
 */
export async function landingFor(session: Session): Promise<string> {
  const repo = await getPlatformRepo(session);

  if (session.orgType === "customer") {
    const profile = await repo.getCustomerProfile();
    // A health audit run before signing up comes with them (docs/DECISIONS.md, P3-2).
    if (await claimVisitorAudit(session)) {
      const held = await takeHeldStage();
      if (!profile?.stage) await repo.setBusinessStage(held ?? "trading");
      return "/health-audit/results";
    }
    // So does a startup roadmap built before signing up (P4-2).
    if (await claimVisitorJourney(session)) {
      const held = await takeHeldStage();
      if (!profile?.stage) await repo.setBusinessStage(held ?? "new");
      return "/toolkit";
    }
    if (!profile?.stage) {
      const held = await takeHeldStage();
      if (held) {
        await repo.setBusinessStage(held);
        return startFor(held);
      }
    }
    return homeFor("customer", profile?.stage ?? null);
  }

  if (session.orgType === "supplier") {
    const entry = await repo.getOwnSupplier();
    if (entry && !entry.approved) await welcomeNewSupplier(session, repo, entry);
  }
  return homeFor(session.orgType, null);
}
