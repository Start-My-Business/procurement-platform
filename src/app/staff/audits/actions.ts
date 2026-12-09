"use server";
import { refresh } from "next/cache";
import * as z from "zod/v4";
import type { FormState } from "@/components/action-form";
import { getStaffAuditRepo } from "@/lib/audit/repo";
import { ActionError } from "@/lib/procurement/errors";
import { requireStaff } from "@/lib/session";

const Share = z.coerce.number({ error: "Enter a percentage." }).int("Use a whole number.").min(0, "Use 0 to 100.").max(100, "Use 0 to 100.");

/** The share of SEO issues the WordPress connector may fix on each audit (docs/DECISIONS.md P3-20). */
export async function setFixShareAction(_: FormState, form: FormData): Promise<FormState> {
  const p = Share.safeParse(form.get("percent"));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Enter a percentage." };
  try {
    await (await getStaffAuditRepo(await requireStaff())).setFixShare(p.data / 100);
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
  refresh();
  return { ok: `Saved. Owners can now fix up to ${p.data}% of the SEO issues on each audit.` };
}
