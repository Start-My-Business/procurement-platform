import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/platform/domain";
import { createClient } from "@/lib/supabase/server";

// The sign-in email links here. Swap the one-time code for a session cookie,
// then continue (through /home) to the page the user originally wanted.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = safeNext(searchParams.get("next"));

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    // Through /home, which brings across anything made without an account, then goes on to next.
    if (!error) return NextResponse.redirect(`${origin}/home?next=${encodeURIComponent(next)}`);
  }
  return NextResponse.redirect(`${origin}/login?error=link`);
}
