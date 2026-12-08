"use server";
// Staff console actions: markup rules and confirming package prices. Each checks the caller is
// SMB staff; row-level security checks it again in the database.
import { refresh } from "next/cache";
import * as z from "zod/v4";
import type { FormState } from "@/components/action-form";
import { CATEGORIES } from "@/lib/procurement/domain";
import { ActionError, getStaffProcurementRepo } from "@/lib/procurement/repo";
import { requireStaff } from "@/lib/session";

const id = z.string().trim().min(1).max(64);
const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form and try again.";

async function staff() {
  return getStaffProcurementRepo(await requireStaff());
}

async function attempt(fn: () => Promise<void>, ok: string): Promise<FormState> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    // A duplicate rule for the same supplier and service.
    if (e instanceof Error && /duplicate|unique/i.test(e.message)) return { error: "There’s already a rule for that supplier and service. Edit it instead." };
    throw e;
  }
  refresh();
  return { ok };
}

const RuleSchema = z.object({
  id: z.union([id, z.literal("")]).optional().transform((v) => v || undefined),
  supplierId: z.union([id, z.literal("")]).optional().transform((v) => v || null),
  category: z.union([z.enum(CATEGORIES as [string, ...string[]]), z.literal("")]).optional().transform((v) => v || null),
  percent: z.coerce.number({ message: "Enter a percentage" }).min(0, "The fee can’t be negative").max(100, "Keep the fee at 100% or less"),
  note: z.string().trim().max(300).optional().transform((v) => v || null),
});

export async function saveMarkupRuleAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await staff();
  const p = RuleSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  return attempt(() => repo.saveMarkupRule(p.data), "Saved. New quotes and orders use this rate; existing ones keep theirs.");
}

export async function deleteMarkupRuleAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await staff();
  const p = z.object({ id }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  return attempt(() => repo.deleteMarkupRule(p.data.id), "Rule removed.");
}

export async function setPackageConfirmedAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await staff();
  const p = z.object({ id, confirmed: z.enum(["yes", "no"]) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  const confirmed = p.data.confirmed === "yes";
  return attempt(
    () => repo.setPackageConfirmed(p.data.id, confirmed),
    confirmed ? "Price confirmed. Customers no longer see “Sample price”." : "Confirmation removed. Customers see “Sample price” again."
  );
}
