"use server";
import { redirect } from "next/navigation";
import * as z from "zod/v4";
import { isDemoMode } from "@/lib/env";
import { safeNext } from "@/lib/platform/domain";
import { peekHeldStage } from "@/lib/platform/front-door";
import { landingFor } from "@/lib/platform/landing";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { sendSignInLink } from "./send-link";

export type LoginState = { sent?: string; error?: string };

/** Sign in, or sign up as a customer. A front-door answer given before sign-up goes with it. */
export async function sendMagicLink(_: LoginState, form: FormData): Promise<LoginState> {
  if (isDemoMode) redirect(await landingFor((await getSession())!));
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
