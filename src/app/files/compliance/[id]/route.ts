// Serves a compliance document to the supplier who uploaded it, or to SMB staff (row-level
// security and storage policies decide; in demo mode the demo store does).
import type { NextRequest } from "next/server";
import { getComplianceFile } from "@/lib/compliance/repo";
import { getSession } from "@/lib/session";

const ALLOWED = new Set(["application/pdf", "image/png", "image/jpeg"]);

export async function GET(_req: NextRequest, ctx: RouteContext<"/files/compliance/[id]">) {
  const { id } = await ctx.params;
  const session = await getSession();
  if (!session) return new Response("Please sign in.", { status: 401 });
  if (!/^[\w-]{1,64}$/.test(id)) return new Response("Not found.", { status: 404 });
  const file = await getComplianceFile(session, id);
  if (!file) return new Response("Not found.", { status: 404 });
  const type = ALLOWED.has(file.type) ? file.type : "application/octet-stream";
  const safeName = file.name.replace(/[^\w.\- ]+/g, "_") || "document";
  return new Response(file.bytes, {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `${type === "application/octet-stream" ? "attachment" : "inline"}; filename="${safeName}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
