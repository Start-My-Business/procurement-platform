"use server";
// The client's own link from their accountant: their answer, and joining SMB. No account needed
// to answer; the token in the link is the only key (only its hash is stored).
import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import * as z from "zod/v4";
import { sendSignInLink } from "@/app/login/send-link";
import type { FormState } from "@/components/action-form";
import { isDemoMode } from "@/lib/env";
import { addDemoCustomer, DEMO_PERSONA_COOKIE } from "@/lib/platform/demo-store";
import { landingFor } from "@/lib/platform/landing";
import { CLIENT_CONSENT_VERSION, clientConsentWording, isToken } from "@/lib/practice/domain";
import { getInviteRepo } from "@/lib/practice/repo";
import { holdPracticeInvite } from "@/lib/practice/run";
import { ActionError } from "@/lib/procurement/errors";
import { getSession } from "@/lib/session";

export async function answerAction(_: FormState, form: FormData): Promise<FormState> {
  const p = z.object({ token: z.string().refine(isToken), answer: z.enum(["yes", "no"]) }).safeParse({ token: form.get("token"), answer: form.get("answer") });
  if (!p.success) return { error: "This link isn't valid. Check you copied all of it." };
  const repo = await getInviteRepo();
  try {
    const v = await repo.view(p.data.token);
    if (!v) return { error: "This link isn't valid any more. Ask your accountant to send a new one." };
    // The wording is built here, not sent by the browser, so the record holds exactly what was shown.
    await repo.consent(p.data.token, p.data.answer === "yes", clientConsentWording(v.practice), CLIENT_CONSENT_VERSION);
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
  refresh();
  return {};
}

const JoinSchema = z.object({
  token: z.string().refine(isToken, "This link isn't valid."),
  email: z.email("Enter a valid email address").max(200),
  business: z.string().trim().min(2, "Enter your business name").max(120),
});

export type JoinState = FormState & { sent?: string };

/** Join SMB free: just an email and the business name. The health check comes with them. */
export async function joinAction(_: JoinState, form: FormData): Promise<JoinState> {
  const p = JoinSchema.safeParse({ token: form.get("token"), email: String(form.get("email") ?? "").trim(), business: form.get("business") });
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the form and try again." };
  const session = await getSession();
  if (session) return { error: "You're already signed in. Sign out first to join as a new business." };
  await holdPracticeInvite(p.data.token);
  if (isDemoMode) {
    const persona = addDemoCustomer({ businessName: p.data.business, email: p.data.email });
    (await cookies()).set(DEMO_PERSONA_COOKIE, persona.id, { httpOnly: true, sameSite: "lax", path: "/" });
    redirect(await landingFor((await getSession({ demoPersonaId: persona.id }))!));
  }
  const r = await sendSignInLink(p.data.email, { account_type: "customer", business_name: p.data.business, business_stage: "trading" });
  return r.error ? { error: r.error } : { sent: p.data.email };
}
