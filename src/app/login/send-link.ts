import "server-only";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";

/**
 * Emails a one-time sign-in link. `signUpData` is only used if this email is new: the sign-up
 * trigger (handle_new_user in supabase/migrations) reads it to create the right kind of
 * organisation. It's untrusted, so the trigger only accepts customer or supplier.
 */
export async function sendSignInLink(email: string, signUpData: Record<string, unknown>, next = "/home"): Promise<{ error?: string }> {
  const h = await headers();
  const origin = h.get("origin") ?? `https://${h.get("host")}`;
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}`, data: signUpData },
  });
  return error ? { error: "We couldn’t send the link. Try again in a minute." } : {};
}
