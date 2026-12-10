"use server";
// Staff add accountancy practices and invite their accountants. The database refuses to add a
// practice on the live site until the B6 sign-off is recorded (practice_settings).
import { refresh } from "next/cache";
import * as z from "zod/v4";
import type { FormState } from "@/components/action-form";
import { sendEmail } from "@/lib/email";
import { accountantInvite } from "@/lib/email/templates";
import { getPlatformRepo } from "@/lib/platform/repo";
import { ACCOUNTANT_INVITE_DAYS } from "@/lib/practice/domain";
import { getStaffPracticeRepo } from "@/lib/practice/repo";
import { accountantLink, newToken } from "@/lib/practice/run";
import { ActionError } from "@/lib/procurement/errors";
import { requireStaff } from "@/lib/session";

const email = z.email("Enter a valid email address").max(200);

async function send(to: string, practice: string, token: string) {
  const session = await requireStaff();
  const sent = await sendEmail(accountantInvite({ to, practice, link: accountantLink(token), days: ACCOUNTANT_INVITE_DAYS }));
  await (await getPlatformRepo(session)).logEvent({ entityType: "email", entityId: "accountant-invite", action: sent.error ? "failed" : "sent", after: { to, practice, via: sent.via } });
}

export async function addPracticeAction(_: FormState, form: FormData): Promise<FormState> {
  const session = await requireStaff();
  const p = z.object({ name: z.string().trim().min(2, "Enter the practice name").max(120), email }).safeParse({ name: form.get("name"), email: String(form.get("email") ?? "").trim() });
  if (!p.success) return { error: p.error.issues[0]?.message };
  const link = newToken();
  try {
    await (await getStaffPracticeRepo(session)).addPractice(p.data.name, p.data.email, link.hash);
    await send(p.data.email, p.data.name, link.token);
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
  refresh();
  return { ok: `${p.data.name} added. We've emailed ${p.data.email} an invitation.` };
}

export async function inviteAccountantAction(_: FormState, form: FormData): Promise<FormState> {
  const session = await requireStaff();
  const p = z.object({ practiceId: z.string().trim().min(1).max(64), name: z.string().max(120), email }).safeParse({
    practiceId: form.get("practiceId"), name: form.get("name"), email: String(form.get("email") ?? "").trim(),
  });
  if (!p.success) return { error: p.error.issues[0]?.message };
  const link = newToken();
  try {
    await (await getStaffPracticeRepo(session)).inviteAccountant(p.data.practiceId, p.data.email, link.hash);
    await send(p.data.email, p.data.name, link.token);
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
  refresh();
  return { ok: `Invitation sent to ${p.data.email}.` };
}
