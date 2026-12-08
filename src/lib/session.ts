import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { isDemoMode } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export type Session = {
  userId: string;
  email: string;
  orgId: string;
  orgName: string;
  isStaff: boolean;
};

export const DEMO_SESSION: Session = {
  userId: "demo-user",
  email: "demo@startmybusiness.com",
  orgId: "demo-org",
  orgName: "Demo Coffee Co.",
  isStaff: true,
};

/** The signed-in user and their business, or null if signed out. */
export async function getSession(): Promise<Session | null> {
  if (isDemoMode) {
    // Demo mode reads no cookies, so say explicitly that this depends on the request.
    // Otherwise Next.js would build these per-customer pages once, ahead of time.
    await connection();
    return DEMO_SESSION;
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const [{ data: membership }, { data: profile }] = await Promise.all([
    supabase.from("memberships").select("org_id, organizations(name)").eq("user_id", user.id).order("created_at").limit(1).maybeSingle(),
    supabase.from("profiles").select("is_staff").eq("id", user.id).maybeSingle(),
  ]);
  if (!membership) return null;
  const org = membership.organizations as unknown as { name: string } | null;
  return {
    userId: user.id,
    email: user.email ?? "",
    orgId: membership.org_id,
    orgName: org?.name ?? "My business",
    isStaff: Boolean(profile?.is_staff),
  };
}

/** Use at the top of every page and Server Action that needs a signed-in user. */
export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}
