"use server";
// Staff compliance actions: verify or reject documents, tiers, approval, suspension, notes,
// adding and inviting suppliers, and sending expiry reminders. Each checks the caller is SMB
// staff; row-level security and database triggers check it again.
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod/v4";
import type { FormState } from "@/components/action-form";
import { approvalProblems } from "@/lib/compliance/domain";
import { runReminders } from "@/lib/compliance/reminders";
import { getStaffComplianceRepo, type StaffComplianceRepo } from "@/lib/compliance/repo";
import { REQUIREMENTS, TIERS, type Tier } from "@/lib/compliance/requirements";
import { sendEmail } from "@/lib/email";
import { documentRejected, supplierApproved, supplierInvite, supplierReinstated, supplierSuspended } from "@/lib/email/templates";
import { env } from "@/lib/env";
import { CATEGORIES, today } from "@/lib/procurement/domain";
import { ActionError } from "@/lib/procurement/errors";
import { requireStaff } from "@/lib/session";

const id = z.string().trim().min(1).max(64);
const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form and try again.";
const tier = z.enum(TIERS as [Tier, ...Tier[]], { message: "Choose a tier" });
const categories = z.array(z.enum(CATEGORIES as [string, ...string[]])).min(1, "Choose at least one service").max(20);

async function staff(): Promise<StaffComplianceRepo> {
  return getStaffComplianceRepo(await requireStaff());
}

async function attempt(fn: () => Promise<void>, ok: string): Promise<FormState> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    if (e instanceof Error && /duplicate|unique/i.test(e.message)) return { error: "That’s already been done." };
    throw e;
  }
  refresh();
  return { ok };
}

async function contactOf(repo: StaffComplianceRepo, supplierId: string) {
  const p = await repo.getProfile(supplierId);
  if (!p) throw new ActionError("Supplier not found.");
  return p;
}

const ReviewSchema = z
  .object({
    docId: id,
    decision: z.enum(["verify", "reject"]),
    expiresOn: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date"), z.literal("")]).optional().transform((v) => v || null),
    cover: z.union([z.coerce.number().min(0).max(100_000_000), z.literal("")]).optional().transform((v) => (v === "" || v == null ? null : v)),
    reason: z.string().trim().max(500).optional().transform((v) => v || null),
  })
  .refine((v) => v.decision === "verify" || v.reason, { message: "Give a reason so the supplier knows what to fix", path: ["reason"] });

export async function reviewDocumentAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await staff();
  const p = ReviewSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  const { docId, decision, expiresOn, cover, reason } = p.data;
  return attempt(async () => {
    const doc = await repo.review(docId, decision === "verify", { expiresOn, cover, reason });
    if (decision === "reject") {
      const sup = await contactOf(repo, doc.supplierId);
      if (sup.contactEmail) {
        await sendEmail(documentRejected({ to: sup.contactEmail, document: REQUIREMENTS[doc.requirement].label, reason: reason!, link: `${env.appUrl}/supplier/compliance` }));
      }
    }
  }, decision === "verify" ? "Verified." : "Rejected. The supplier has been told why.");
}

export async function setTierAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await staff();
  const p = z.object({ supplierId: id, tier }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  return attempt(() => repo.setTier(p.data.supplierId, p.data.tier), "Tier saved.");
}

export async function approveSupplierAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await staff();
  const p = z.object({ supplierId: id, tier }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  return attempt(async () => {
    const sup = await contactOf(repo, p.data.supplierId);
    const problems = approvalProblems(sup, today());
    if (problems.length) throw new ActionError(`Not yet: ${problems[0]}.`);
    await repo.approve(sup.supplierId, p.data.tier);
    if (sup.contactEmail) await sendEmail(supplierApproved({ to: sup.contactEmail, businessName: sup.name, link: `${env.appUrl}/supplier` }));
  }, "Approved. The supplier is in the matching pool and has been told.");
}

export async function suspendAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await staff();
  const p = z.object({ supplierId: id, reason: z.string().trim().min(5, "Give the reason (the supplier will see it)").max(500) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  return attempt(async () => {
    const sup = await contactOf(repo, p.data.supplierId);
    await repo.suspend(sup.supplierId, p.data.reason);
    if (sup.contactEmail) await sendEmail(supplierSuspended({ to: sup.contactEmail, reason: p.data.reason, link: `${env.appUrl}/supplier` }));
  }, "Suspended. No new requests reach this supplier; jobs underway carry on.");
}

export async function reinstateAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await staff();
  const p = z.object({ supplierId: id }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  return attempt(async () => {
    const sup = await contactOf(repo, p.data.supplierId);
    await repo.reinstate(sup.supplierId);
    if (sup.contactEmail) await sendEmail(supplierReinstated({ to: sup.contactEmail, link: `${env.appUrl}/supplier` }));
  }, "Reinstated.");
}

export async function addNoteAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await staff();
  const p = z.object({ supplierId: id, body: z.string().trim().min(1, "Write the note").max(2000) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  return attempt(() => repo.addNote(p.data.supplierId, p.data.body), "Note saved.");
}

export async function setServicesAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await staff();
  const p = z.object({ supplierId: id, categories }).safeParse({ supplierId: form.get("supplierId"), categories: form.getAll("categories") });
  if (!p.success) return { error: firstIssue(p.error) };
  return attempt(() => repo.setServices(p.data.supplierId, p.data.categories), "Services saved. Any new documents they need are now on their checklist.");
}

async function invite(repo: StaffComplianceRepo, supplierId: string) {
  const sup = await contactOf(repo, supplierId);
  if (!sup.contactEmail) throw new ActionError("Add a contact email first.");
  if (sup.hasAccount) throw new ActionError("This supplier already has an account.");
  await sendEmail(supplierInvite({ to: sup.contactEmail, businessName: sup.name, link: `${env.appUrl}/join/supplier?email=${encodeURIComponent(sup.contactEmail)}` }));
  await repo.markInvited(supplierId);
}

const AddSchema = z.object({
  name: z.string().trim().min(2, "Enter the business name").max(120),
  email: z.email("Enter a valid email address").max(200),
  categories,
});

export async function addSupplierAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await staff();
  const p = AddSchema.safeParse({ name: form.get("name"), email: String(form.get("email") ?? "").trim(), categories: form.getAll("categories") });
  if (!p.success) return { error: firstIssue(p.error) };
  let supplierId = "";
  try {
    supplierId = await repo.addSupplier(p.data);
    await invite(repo, supplierId);
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
  redirect(`/staff/suppliers/${supplierId}?added=1`);
}

export async function sendInviteAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await staff();
  const p = z.object({ supplierId: id }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  return attempt(() => invite(repo, p.data.supplierId), "Invitation sent. They join by signing up with that email address.");
}

export async function sendRemindersAction(_: FormState): Promise<FormState> {
  void _;
  const repo = await staff();
  try {
    const r = await runReminders(repo);
    refresh();
    return { ok: r.sent ? `Sent ${r.sent} reminder${r.sent === 1 ? "" : "s"}: ${r.lines.join("; ")}.` : "No reminders are due today." };
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
}
