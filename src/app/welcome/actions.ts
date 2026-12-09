"use server";
// The answer to "Is your business new, or already trading?". Called from the front door (/)
// and from /welcome. Saved on the customer profile; a signed-out visitor's answer waits in a
// cookie until they've signed up.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isDemoMode } from "@/lib/env";
import { DEMO_PERSONA_COOKIE } from "@/lib/platform/demo-store";
import { LIVE_ROUTES, parseStage, PORTAL_HOME, ROUTE_MODULE, startFor } from "@/lib/platform/domain";
import { holdStage } from "@/lib/platform/front-door";
import { getPlatformRepo } from "@/lib/platform/repo";
import { getSession } from "@/lib/session";

export async function chooseStageAction(form: FormData) {
  const stage = parseStage(form.get("stage"));
  if (!stage) redirect("/?error=choose");

  let session = await getSession();
  // Signed out: the health audit and the startup toolkit need no account (docs/DECISIONS.md,
  // P3-2 and P4-2). The answer is held, and saved if they sign up later.
  if (!session && LIVE_ROUTES[ROUTE_MODULE[stage].module]) {
    await holdStage(stage);
    redirect(ROUTE_MODULE[stage].path);
  }
  // Demo mode: answering the question otherwise means "show me the customer side".
  if (isDemoMode && session?.orgType !== "customer") {
    (await cookies()).set(DEMO_PERSONA_COOKIE, "customer", { httpOnly: true, sameSite: "lax", path: "/" });
    session = await getSession({ demoPersonaId: "customer" });
  }

  if (!session) {
    await holdStage(stage);
    redirect(`/login?start=${stage}`);
  }
  if (session.orgType !== "customer") redirect(PORTAL_HOME[session.orgType]);

  await (await getPlatformRepo(session)).setBusinessStage(stage);
  redirect(startFor(stage));
}
