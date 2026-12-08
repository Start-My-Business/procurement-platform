"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import * as z from "zod/v4";
import { isDemoMode } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export type LoginState = { sent?: string; error?: string };

const safeNext = (v: unknown) => (typeof v === "string" && v.startsWith("/") && !v.startsWith("//") ? v : "/procurement");

export async function sendMagicLink(_: LoginState, form: FormData): Promise<LoginState> {
  if (isDemoMode) redirect("/procurement");
  const email = z.email().safeParse(String(form.get("email") ?? "").trim());
  if (!email.success) return { error: "Enter a valid email address." };
  const businessName = String(form.get("business") ?? "").trim().slice(0, 120);

  const h = await headers();
  const origin = h.get("origin") ?? `https://${h.get("host")}`;
  const next = safeNext(form.get("next"));

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: email.data,
    options: {
      emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}`,
      // Used by the sign-up trigger to name the new business.
      data: businessName ? { business_name: businessName } : undefined,
    },
  });
  if (error) return { error: "We couldn’t send the link. Try again in a minute." };
  return { sent: email.data };
}

export async function signOut() {
  if (!isDemoMode) {
    const supabase = await createClient();
    await supabase.auth.signOut();
  }
  redirect("/login");
}
