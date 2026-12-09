// Where WordPress's "Authorise application" screen sends the owner back (docs/DECISIONS.md P3-25).
// WordPress adds site_url, user_login and password to the address on approval, or success=false
// on rejection. We accept the answer only with the one-time state this business started, for the
// audited site, and check the login with WordPress before saving it, encrypted.
import type { NextRequest } from "next/server";
import { getAuditRepo } from "@/lib/audit/repo";
import { saveConnection, takePending } from "@/lib/audit/wp-connect";
import { ActionError } from "@/lib/procurement/errors";
import { getSession } from "@/lib/session";

type Outcome = { done: "connected" | "rejected" | "failed"; why?: string };

const PAGE = "/health-audit/deepen/website";
const NO_STORE = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** In a popup: tell the page that opened it, then close. Otherwise go back to the page. */
function finish(req: NextRequest, popup: boolean, o: Outcome): Response {
  const target = new URL(PAGE, req.nextUrl.origin);
  target.searchParams.set("done", o.done);
  if (o.why) target.searchParams.set("why", o.why.slice(0, 300));
  if (!popup) return new Response(null, { status: 303, headers: { ...NO_STORE, Location: target.toString() } });
  const msg = JSON.stringify({ type: "smb-wp", href: target.pathname + target.search }).replace(/</g, "\\u003c");
  const html = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>Connecting WordPress</title></head>
<body style="font-family:system-ui,sans-serif;padding:2rem">
<p>${o.done === "connected" ? "Connected. You can close this window." : esc(o.why ?? "Not connected.")}</p>
<p><a href="${esc(target.pathname + target.search)}">Back to Start My Business</a></p>
<script>
  try { if (window.opener && window.opener.location.origin === location.origin) { window.opener.postMessage(${msg}, location.origin); window.close(); } } catch (e) {}
</script></body></html>`;
  return new Response(html, { headers: { ...NO_STORE, "Content-Type": "text/html; charset=utf-8" } });
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const session = await getSession();
  if (!session || session.orgType !== "customer") {
    return new Response(null, { status: 303, headers: { ...NO_STORE, Location: new URL("/login", req.nextUrl.origin).toString() } });
  }
  const pending = await takePending(q.get("state"), session.orgId);
  if (!pending) return finish(req, false, { done: "failed", why: "That connection request has expired or wasn’t started here. Try again." });
  if (q.get("rejected") || q.get("success") === "false") return finish(req, pending.popup, { done: "rejected" });

  const site = q.get("site_url") ?? "";
  const username = q.get("user_login") ?? "";
  const password = q.get("password") ?? "";
  if (!site || !username || !password || site.length > 300 || username.length > 120 || password.length > 200) {
    return finish(req, pending.popup, { done: "failed", why: "WordPress didn’t send the connection details. Try again, or use an application password." });
  }
  try {
    const repo = await getAuditRepo({ kind: "business", session });
    // saveConnection checks the site is the audited one, limits attempts and checks the login
    // with WordPress before anything is stored.
    if (!/^https?:\/\//.test(site)) throw new ActionError("WordPress sent an unexpected address.");
    await saveConnection(repo, session, { site, api: pending.api, username, password });
    return finish(req, pending.popup, { done: "connected" });
  } catch (e) {
    if (e instanceof ActionError) return finish(req, pending.popup, { done: "failed", why: e.message });
    console.error("WordPress connection failed", e);
    return finish(req, pending.popup, { done: "failed", why: "Something went wrong. Try again, or use an application password." });
  }
}
