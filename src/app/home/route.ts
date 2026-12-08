// Sends each signed-in person to their own portal. Only for full page loads, such as the
// sign-in email link (see /auth/callback). Server Actions use landingFor() directly instead.
import { redirect } from "next/navigation";
import { landingFor } from "@/lib/platform/landing";
import { getSession } from "@/lib/session";

export async function GET() {
  const session = await getSession();
  if (!session) redirect("/login");
  redirect(await landingFor(session));
}
