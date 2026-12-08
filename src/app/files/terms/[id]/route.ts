// Serves a supplier's terms PDF to someone allowed to read it (row-level security and storage
// policies decide; in demo mode the demo store does).
import type { NextRequest } from "next/server";
import { getTermsFile } from "@/lib/procurement/repo";
import { getSession } from "@/lib/session";

export async function GET(_req: NextRequest, ctx: RouteContext<"/files/terms/[id]">) {
  const { id } = await ctx.params;
  const session = await getSession();
  if (!session) return new Response("Please sign in.", { status: 401 });
  if (!/^[\w-]{1,64}$/.test(id)) return new Response("Not found.", { status: 404 });
  const file = await getTermsFile(session, id);
  if (!file) return new Response("Not found.", { status: 404 });
  const safeName = file.name.replace(/[^\w.\- ]+/g, "_") || "terms.pdf";
  return new Response(file.bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${safeName}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
