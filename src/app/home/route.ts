// Sends each signed-in person to their own portal, or back to `next` (e.g. the order they were
// placing). Only for full page loads, such as the sign-in email link (see /auth/callback), so it
// can bring across what they made without an account. Server Actions use landingFor() directly.
import type { NextRequest } from "next/server";
import { redirect } from "next/navigation";
import { landingFor } from "@/lib/platform/landing";
import { getSession } from "@/lib/session";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) redirect("/login");
  redirect(await landingFor(session, req.nextUrl.searchParams.get("next")));
}
