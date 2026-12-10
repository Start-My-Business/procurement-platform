// The daily compliance run: expiry reminders at 60, 30 and 14 days, and the expiry notice (the
// supplier drops out of matching on its own, because matching checks expiry dates every time).
// Also deletes the data of signed-out visitors not seen for 12 months (docs/DECISIONS.md, P3-27).
// Call it once a day with "Authorization: Bearer <CRON_SECRET>".
import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { cleanUpAudits } from "@/lib/audit/repo";
import { runReminders } from "@/lib/compliance/reminders";
import { adminReminderSource } from "@/lib/compliance/repo";
import { env } from "@/lib/env";

function authorised(req: NextRequest) {
  if (!env.cronSecret) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${env.cronSecret}`);
  return given.length === want.length && timingSafeEqual(given, want);
}

export async function GET(req: NextRequest) {
  if (!authorised(req)) return Response.json({ error: "Not authorised." }, { status: 401 });
  const src = adminReminderSource();
  if (!src) return Response.json({ error: "SUPABASE_SECRET_KEY isn’t set, so the run can’t read supplier documents." }, { status: 503 });
  const r = await runReminders(src);
  const audits = await cleanUpAudits();
  return Response.json({ sent: r.sent, reminders: r.lines, auditCleanUp: audits }, { headers: { "Cache-Control": "no-store" } });
}
