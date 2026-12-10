import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { isDemoMode } from "@/lib/env";
import { DEMO_PERSONA_COOKIE, DEMO_VISITOR, demoOrg, demoPersona, demoState } from "@/lib/platform/demo-store";
import { pickMembership, PORTAL_HOME, type Membership, type MemberRole, type OrgType } from "@/lib/platform/domain";
import { createClient } from "@/lib/supabase/server";

export type Session = {
  userId: string;
  email: string;
  /** The organisation the person is acting as right now, and its type (which decides the portal). */
  orgId: string;
  orgName: string;
  orgType: OrgType;
  role: MemberRole;
  /** Every organisation they belong to. Most people have one. */
  memberships: Membership[];
  isStaff: boolean;
  /** Demo mode only: which sample persona this is. */
  demoPersonaId?: string;
};

/** Remembers which of a person's organisations they're acting as. */
export const ACTIVE_ORG_COOKIE = "smb_org";

function build(userId: string, email: string, memberships: Membership[], active: Membership, demoPersonaId?: string): Session {
  return {
    userId,
    email,
    orgId: active.orgId,
    orgName: active.orgName,
    orgType: active.orgType,
    role: active.role,
    memberships,
    isStaff: memberships.some((m) => m.orgType === "smb"),
    demoPersonaId,
  };
}

async function demoSession(personaId?: string): Promise<Session | null> {
  // Demo data lives in server memory and uses the clock, not the network. Say explicitly that it
  // depends on the request, or Next.js would try to render it ahead of time from the cookie alone.
  await connection();
  const id = personaId ?? (await cookies()).get(DEMO_PERSONA_COOKIE)?.value;
  if (id === DEMO_VISITOR) return null; // signed out
  const persona = demoPersona(id);
  const memberships = demoState()
    .personas.filter((p) => p.userId === persona.userId)
    .map((p) => {
      const o = demoOrg(p.orgId)!;
      return { orgId: o.id, orgName: o.name, orgType: o.type, role: p.role } satisfies Membership;
    });
  return build(persona.userId, persona.email, memberships, memberships[0], persona.id);
}

/**
 * The signed-in user and the organisation they're acting as, or null if signed out.
 * `as` overrides the cookies, for an action that has just changed them in this same request.
 */
export async function getSession(as?: { orgId?: string; demoPersonaId?: string }): Promise<Session | null> {
  if (isDemoMode) return demoSession(as?.demoPersonaId);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data } = await supabase
    .from("memberships")
    .select("org_id, role, organizations(name, type)")
    .eq("user_id", user.id)
    .order("created_at");
  const memberships: Membership[] = (data ?? []).map((m) => {
    const o = m.organizations as unknown as { name: string; type: OrgType } | null;
    return { orgId: m.org_id as string, orgName: o?.name ?? "My business", orgType: o?.type ?? "customer", role: m.role as MemberRole };
  });
  const active = pickMembership(memberships, as?.orgId ?? (await cookies()).get(ACTIVE_ORG_COOKIE)?.value);
  return active ? build(user.id, user.email ?? "", memberships, active) : null;
}

/** Use at the top of every page and Server Action that needs a signed-in user. */
export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

/** For pages and actions in one portal. Anyone else is sent to their own portal. */
export async function requirePortal(type: OrgType): Promise<Session> {
  const session = await requireSession();
  if (session.orgType !== type) redirect(PORTAL_HOME[session.orgType]);
  return session;
}

export const requireCustomer = () => requirePortal("customer");
export const requireSupplier = () => requirePortal("supplier");
export const requireStaff = () => requirePortal("smb");
export const requirePractice = () => requirePortal("practice");
