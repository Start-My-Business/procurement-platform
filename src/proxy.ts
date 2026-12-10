// Runs before every page request (Next.js 16 calls this "proxy"; it used to be "middleware").
// It keeps the Supabase login session fresh, sends signed-out visitors to /login, and sends
// signed-in people past the front door to their portal.
// This is only a quick first check: every page and action checks the user again on the server.
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { env, isDemoMode } from "@/lib/env";

// The health audit, startup toolkit and concierge work without an account (docs/DECISIONS.md P3-2, P3-26, P4-2, P6-2),
// and so does a client's own invitation link from their accountant (P7-1).
const PUBLIC_PREFIXES = ["/login", "/auth", "/join", "/invite", "/health-audit", "/toolkit", "/concierge"];
const isPublic = (path: string) => path === "/" || PUBLIC_PREFIXES.some((p) => path === p || path.startsWith(p + "/"));

// A signed-out visitor's audit key and roadmap: kept for 12 months after their last visit (P3-27).
const VISITOR_COOKIES = ["smb_audit", "smb_roadmap"];
const VISITOR_MAX_AGE = 60 * 60 * 24 * 365;

/** Each page a signed-out visitor opens keeps their cookies for another 12 months. */
function renewVisitorCookies(request: NextRequest, response: NextResponse, signedOut: boolean) {
  if (!signedOut || request.method !== "GET") return response;
  for (const name of VISITOR_COOKIES) {
    const value = request.cookies.get(name)?.value;
    if (value) response.cookies.set(name, value, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: VISITOR_MAX_AGE });
  }
  return response;
}

export async function proxy(request: NextRequest) {
  if (isDemoMode) return renewVisitorCookies(request, NextResponse.next(), request.cookies.get("smb_demo_as")?.value === "visitor");

  let response = NextResponse.next({ request });
  const supabase = createServerClient(env.supabaseUrl, env.supabaseKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        toSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // Don't put code between createServerClient and getUser(): it refreshes the session.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  if (!user && !isPublic(path)) return redirectKeepingCookies(request, response, "/login", path);
  if (user && path === "/") return redirectKeepingCookies(request, response, "/home");
  return renewVisitorCookies(request, response, !user);
}

// A redirect that still carries any refreshed session cookies.
function redirectKeepingCookies(request: NextRequest, from: NextResponse, pathname: string, next?: string) {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = "";
  if (next) url.searchParams.set("next", next);
  const res = NextResponse.redirect(url);
  from.cookies.getAll().forEach((c) => res.cookies.set(c));
  return res;
}

export const config = {
  // Everything except static files and images.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\.(?:png|jpg|jpeg|svg|webp|ico)$).*)"],
};
