import "server-only";
import { sendEmail } from "@/lib/email";
import { documentExpired, expiryReminder, staffDocumentExpired } from "@/lib/email/templates";
import { env } from "@/lib/env";
import { formatDate, today as todayIso } from "@/lib/procurement/domain";
import { daysFrom, dueReminders, matchableCategories } from "./domain";
import type { ReminderSource } from "./repo";
import { REQUIREMENTS, rulesForCategories } from "./requirements";

/**
 * Sends the expiry reminders that are due (60, 30 and 14 days before, and a notice on expiry)
 * and records each one so it's sent once. Suspension itself needs no job: the matching rule
 * checks expiry dates every time. Run daily by /api/cron/compliance, or by staff on demand.
 */
export async function runReminders(src: ReminderSource, today = todayIso()): Promise<{ sent: number; lines: string[] }> {
  const profiles = await src.listProfiles();
  const relevant = profiles.flatMap((p) => {
    const needed = new Set(rulesForCategories(p.categories).map((r) => r.id));
    return p.docs.filter((d) => needed.has(d.requirement));
  });
  const due = dueReminders(relevant, await src.remindersSent(), today);
  const lines: string[] = [];
  for (const { doc, stage } of due) {
    const p = profiles.find((x) => x.supplierId === doc.supplierId)!;
    const document = REQUIREMENTS[doc.requirement].label;
    const expiresOn = formatDate(doc.expiresOn);
    const link = `${env.appUrl}/supplier/compliance`;
    if (p.contactEmail) {
      await sendEmail(
        stage === "expired"
          ? documentExpired({ to: p.contactEmail, document, expiresOn, services: p.categories.filter((c) => !matchableCategories(p, today).includes(c)), link })
          : expiryReminder({ to: p.contactEmail, document, expiresOn, days: daysFrom(today, doc.expiresOn!), link })
      );
    }
    if (stage === "expired" && env.staffEmail) {
      await sendEmail(staffDocumentExpired({ to: env.staffEmail, supplierName: p.name, document, expiresOn, link: `${env.appUrl}/staff/suppliers/${p.supplierId}` }));
    }
    await src.recordReminder(doc.id, stage);
    lines.push(`${p.name}: ${document} ${stage === "expired" ? "expired" : `expires within ${stage} days`}${p.contactEmail ? "" : " (no contact email, so not sent)"}`);
  }
  return { sent: due.length, lines };
}
