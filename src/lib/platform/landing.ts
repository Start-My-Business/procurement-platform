import "server-only";
import type { Session } from "@/lib/session";
import { homeFor, startFor } from "./domain";
import { takeHeldStage } from "./front-door";
import { getPlatformRepo } from "./repo";
import { welcomeNewSupplier } from "./supplier-onboarding";

/**
 * The page a signed-in person should land on, doing any first-visit work on the way:
 * saving a front-door answer given before sign-up, and welcoming a new supplier.
 *
 * Server Actions must redirect straight to this page, never to /home: /home is a Route
 * Handler, and redirecting an action there leaves the browser's address on /home, so the
 * next form submitted would post to it and fail.
 */
export async function landingFor(session: Session): Promise<string> {
  const repo = await getPlatformRepo(session);

  if (session.orgType === "customer") {
    const profile = await repo.getCustomerProfile();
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
