"use server";
// An accountant accepting SMB's invitation to their practice. Nobody can sign up as a practice
// without one (practices are added by SMB staff).
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import * as z from "zod/v4";
import { sendSignInLink } from "@/app/login/send-link";
import type { FormState } from "@/components/action-form";
import { isDemoMode } from "@/lib/env";
import { DEMO_PERSONA_COOKIE } from "@/lib/platform/demo-store";
import { demoJoinAsAccountant } from "@/lib/practice/demo-store";
import { isToken } from "@/lib/practice/domain";
import { getAccountantInviteRepo } from "@/lib/practice/repo";
import { ActionError } from "@/lib/procurement/errors";
import { ACTIVE_ORG_COOKIE, getSession } from "@/lib/session";

export type AcceptState = FormState & { sent?: string };
const token = z.string().refine(isToken, "This invitation link isn't valid.");

/** Signed out: email a sign-in link. New accounts join the practice as they're created. */
export async function acceptSignedOutAction(_: AcceptState, form: FormData): Promise<AcceptState> {
  const p = z.object({ token, email: z.email("Enter a valid email address").max(200) }).safeParse({ token: form.get("token"), email: String(form.get("email") ?? "").trim() });
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the form and try again." };
  const view = await (await getAccountantInviteRepo()).view(p.data.token).catch(() => null);
  if (!view || view.accepted || view.expired) return { error: "This invitation can't be used any more. Ask SMB to send a new one." };
  if (view.email !== p.data.email.toLowerCase()) return { error: "Use the email address the invitation was sent to." };
  if (isDemoMode) {
    const persona = demoJoinAsAccountant(p.data.token, p.data.email);
    if (!persona) return { error: "This invitation can't be used any more. Ask SMB to send a new one." };
    (await cookies()).set(DEMO_PERSONA_COOKIE, persona.id, { httpOnly: true, sameSite: "lax", path: "/" });
    redirect("/practice");
  }
  // Back to this page once signed in: someone who already had an account accepts there.
  const r = await sendSignInLink(p.data.email, { account_type: "accountant", practice_invite: p.data.token }, `/join/accountant?invite=${p.data.token}`);
  return r.error ? { error: r.error } : { sent: p.data.email };
}

/** Signed in: join the practice and switch to it. */
export async function acceptSignedInAction(_: FormState, form: FormData): Promise<FormState> {
  const p = token.safeParse(form.get("token"));
  if (!p.success) return { error: p.error.issues[0]?.message };
  const session = await getSession();
  if (!session) return { error: "Sign in first." };
  let practiceId = "";
  try {
    practiceId = await (await getAccountantInviteRepo()).accept(p.data, session);
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
  (await cookies()).set(ACTIVE_ORG_COOKIE, practiceId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
  redirect("/practice");
}
