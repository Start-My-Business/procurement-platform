import "server-only";
import { sendEmail } from "@/lib/email";
import { staffNewSupplierApplication, supplierApplicationReceived } from "@/lib/email/templates";
import { env } from "@/lib/env";
import type { Session } from "@/lib/session";
import type { PanelEntry, PlatformRepo } from "./repo";

/**
 * The first time a new supplier signs in: confirm we've got their application, and tell SMB
 * staff (if SMB_STAFF_EMAIL is set). The event log records that it's been sent, so it's sent once.
 */
export async function welcomeNewSupplier(session: Session, repo: PlatformRepo, entry: PanelEntry) {
  const tag = "supplier-application-received";
  if (await repo.hasEvent("email", tag)) return;
  const sent = await sendEmail(supplierApplicationReceived({ to: session.email, businessName: entry.name }));
  await repo.logEvent({ entityType: "email", entityId: tag, action: sent.error ? "failed" : "sent", after: { to: session.email, via: sent.via } });
  if (env.staffEmail) {
    await sendEmail(staffNewSupplierApplication({ to: env.staffEmail, businessName: entry.name, email: session.email, categories: entry.categories }));
  }
}
