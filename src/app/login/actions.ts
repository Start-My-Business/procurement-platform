"use server";
import { redirect } from "next/navigation";
import * as z from "zod/v4";
import { cookies } from "next/headers";
import { isDemoMode } from "@/lib/env";
import { addDemoCustomer, DEMO_PERSONA_COOKIE } from "@/lib/platform/demo-store";
import { safeNext } from "@/lib/platform/domain";
import { peekHeldStage } from "@/lib/platform/front-door";
import { landingFor } from "@/lib/platform/landing";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { sendSignInLink } from "./send-link";

export type LoginState = { sent?: string; error?: string };

/** Sign in, or sign up as a customer. A front-door answer given before sign-up goes with it. */
export async function sendMagicLink(_: LoginState, form: FormData): Promise<LoginState> {
  if (isDemoMode) {
    const session = await getSession();
    if (session) redirect(await landingFor(session));
    // Signed out in demo mode: "sign up" as a new sample customer (no email is sent).
    const email = z.email().safeParse(String(form.get("email") ?? "").trim());
    if (!email.success) return { error: "Enter a valid email address." };
    const persona = addDemoCustomer({ businessName: String(form.get("business") ?? "").trim().slice(0, 120), email: email.data });
    (await cookies()).set(DEMO_PERSONA_COOKIE, persona.id, { httpOnly: true, sameSite: "lax", path: "/" });
    redirect(await landingFor((await getSession({ demoPersonaId: persona.id }))!, form.get("next")));
  }
  const email = z.email().safeParse(String(form.get("email") ?? "").trim());
  if (!email.success) return { error: "Enter a valid email address." };
  const businessName = String(form.get("business") ?? "").trim().slice(0, 120);
  const stage = await peekHeldStage();

  const result = await sendSignInLink(
    email.data,
    { account_type: "customer", ...(businessName && { business_name: businessName }), ...(stage && { business_stage: stage }) },
    safeNext(form.get("next"))
  );
  return result.error ? { error: result.error } : { sent: email.data };
}

export async function signOut() {
  if (!isDemoMode) {
    const supabase = await createClient();
    await supabase.auth.signOut();
  }
  redirect("/");
}
