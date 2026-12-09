"use server";
// Switching who you are: which of your organisations you act as, and (demo mode only)
// which sample persona you're viewing as. Both only set a cookie; every page re-checks access.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import * as z from "zod/v4";
import { isDemoMode } from "@/lib/env";
import { DEMO_PERSONA_COOKIE, DEMO_VISITOR, demoState } from "@/lib/platform/demo-store";
import { landingFor } from "@/lib/platform/landing";
import { ACTIVE_ORG_COOKIE, getSession, requireSession } from "@/lib/session";

const cookieOptions = { httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 };

export async function switchOrgAction(form: FormData) {
  const session = await requireSession();
  const orgId = z.string().min(1).parse(form.get("orgId"));
  if (!session.memberships.some((m) => m.orgId === orgId)) throw new Error("You're not a member of that organisation.");
  (await cookies()).set(ACTIVE_ORG_COOKIE, orgId, cookieOptions);
  // Straight to the page, never via /home (see landingFor).
  redirect(await landingFor((await getSession({ orgId }))!));
}

export async function switchDemoPersonaAction(form: FormData) {
  if (!isDemoMode) throw new Error("Only available in demo mode.");
  const id = z.string().min(1).parse(form.get("persona"));
  if (id === DEMO_VISITOR) {
    (await cookies()).set(DEMO_PERSONA_COOKIE, id, cookieOptions);
    redirect("/");
  }
  if (!demoState().personas.some((p) => p.id === id)) throw new Error("Unknown persona.");
  (await cookies()).set(DEMO_PERSONA_COOKIE, id, cookieOptions);
  redirect(await landingFor((await getSession({ demoPersonaId: id }))!));
}
