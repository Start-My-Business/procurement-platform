import "server-only";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

// A client that bypasses row-level security. Used ONLY for two things:
//   - finding the email addresses of the people on the other side of a request, to notify them;
//   - the daily compliance reminder run (/api/cron/compliance), which has no signed-in user.
// Never return its results to the browser, and never use it for anything else.
const admin = env.supabaseUrl && env.supabaseSecretKey
  ? createClient(env.supabaseUrl, env.supabaseSecretKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

async function orgEmails(orgId: string | null | undefined): Promise<string[]> {
  if (!admin || !orgId) return [];
  const { data } = await admin.from("memberships").select("profiles(email)").eq("org_id", orgId);
  return (data ?? []).flatMap((m) => {
    const p = m.profiles as unknown as { email: string | null } | { email: string | null }[] | null;
    return (Array.isArray(p) ? p : [p]).map((x) => x?.email).filter((e): e is string => Boolean(e));
  });
}

/** Emails of the customer business that owns a request. */
export async function customerEmails(requestId: string): Promise<string[]> {
  if (!admin) return [];
  const { data } = await admin.from("procurement_requests").select("org_id").eq("id", requestId).maybeSingle();
  return orgEmails(data?.org_id as string | undefined);
}

/** Emails of a supplier's own organisation (panel entries added by SMB have none). */
export async function supplierEmails(supplierId: string): Promise<string[]> {
  if (!admin) return [];
  const { data } = await admin.from("suppliers").select("org_id").eq("id", supplierId).maybeSingle();
  return orgEmails(data?.org_id as string | undefined);
}

export const canLookUpRecipients = Boolean(admin);

/** For the scheduled compliance run only (src/lib/compliance/repo.ts adminReminderSource). */
export const adminClientForReminders = () => admin;
