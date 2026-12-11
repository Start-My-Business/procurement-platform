// The original file of a supplier import (stage U2), for staff only. In Supabase it redirects to a
// one-minute download link (the storage policy checks the caller is staff); in demo mode the file
// is served from memory.
import type { NextRequest } from "next/server";
import { isDemoMode } from "@/lib/env";
import { getSession } from "@/lib/session";
import { demoImportFile } from "@/lib/supplier-db/demo-store";
import { getSupplierDbRepo } from "@/lib/supplier-db/repo";

export async function GET(_req: NextRequest, ctx: RouteContext<"/staff/supplier-database/imports/[id]/file">) {
  const { id } = await ctx.params;
  const session = await getSession();
  if (!session) return new Response("Please sign in.", { status: 401 });
  if (session.orgType !== "smb") return new Response("Only SMB staff can open this file.", { status: 403 });
  if (!/^[\w-]{1,64}$/.test(id)) return new Response("Not found.", { status: 404 });
  if (isDemoMode) {
    const file = demoImportFile(id);
    if (!file) return new Response("Not found.", { status: 404 });
    const safeName = file.name.replace(/[^\w.\- ]+/g, "_") || "import";
    return new Response(new Uint8Array(file.bytes), {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${safeName}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  const url = await (await getSupplierDbRepo(session)).importFileUrl(id);
  if (!url) return new Response("Not found.", { status: 404 });
  return Response.redirect(url, 303);
}
