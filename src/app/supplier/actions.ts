"use server";
// Supplier portal actions. Each checks the session and validates its input; the repo (database
// functions in Supabase) checks the supplier was invited to, or won, that request.
import { refresh } from "next/cache";
import * as z from "zod/v4";
import type { FormState } from "@/components/action-form";
import { CATEGORIES, today } from "@/lib/procurement/domain";
import { notify } from "@/lib/procurement/notify";
import { ActionError, getSupplierRepo, type SupplierRepo } from "@/lib/procurement/repo";
import { requireSupplier } from "@/lib/session";

const id = z.string().trim().min(1).max(64);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date");
const optDate = z.union([isoDate, z.literal("")]).transform((v) => v || null);
const optMoney = z.union([z.coerce.number().positive().max(10_000_000), z.literal("")]).transform((v) => (v === "" ? null : v));
const lines = (label: string, min = 0) =>
  z
    .string()
    .max(5000)
    .transform((t) => t.split("\n").map((s) => s.replace(/^[-•*]\s*/, "").trim()).filter(Boolean))
    .pipe(z.array(z.string().max(300)).min(min, `Add at least one ${label}`).max(15, `Keep it to 15 ${label}s or fewer`));

const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form and try again.";

async function supplier(): Promise<SupplierRepo> {
  return getSupplierRepo(await requireSupplier());
}

async function attempt(fn: () => Promise<void>, ok?: string): Promise<FormState> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
  refresh();
  return ok ? { ok } : {};
}

async function work(repo: SupplierRepo, requestId: string) {
  return (await repo.listWork()).find((w) => w.id === requestId) ?? null;
}

// ---------- Quotes ----------
const QuoteSchema = z
  .object({
    requestId: id,
    price: z.coerce.number({ message: "Enter your price" }).positive("Enter your price").max(10_000_000),
    startDate: isoDate,
    finishDate: isoDate,
    notes: z.string().trim().max(2000).optional().transform((v) => v || null),
  })
  .refine((q) => q.finishDate >= q.startDate, { message: "The finish date must be on or after the start date" });

export async function submitQuoteAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await supplier();
  const p = QuoteSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  const { requestId, ...q } = p.data;
  const res = await attempt(() => repo.submitQuote(requestId, q));
  if (res.error) return res;
  const [w, me] = await Promise.all([work(repo, requestId), repo.me()]);
  if (w && me) await notify.quoteReceived(w, me.name);
  return { ok: "Quote sent. The customer will see it with your terms attached." };
}

export async function declineQuoteAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await supplier();
  const p = z.object({ requestId: id }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  return attempt(() => repo.declineQuote(p.data.requestId), "You’ve declined this request.");
}

// ---------- Jobs ----------
export async function submitMilestoneAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await supplier();
  const p = z
    .object({ requestId: id, milestoneId: id, note: z.string().trim().max(1000).optional().transform((v) => v || null) })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  const res = await attempt(() => repo.submitMilestone(p.data.milestoneId, p.data.note));
  if (res.error) return res;
  const w = await work(repo, p.data.requestId);
  const m = w?.job?.milestones.find((x) => x.id === p.data.milestoneId);
  if (w && m) await notify.milestoneSubmitted(w, m.label);
  return { ok: "Marked complete. The customer will accept it or return it." };
}

const ChangeSchema = z.object({
  requestId: id,
  description: z.string().trim().min(5, "Describe the change").max(2000),
  newPrice: optMoney,
  newFinish: optDate,
});

export async function raiseChangeAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await supplier();
  const p = ChangeSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  if (p.data.newFinish && p.data.newFinish < today()) return { error: "The new finish date can’t be in the past." };
  const { requestId, ...c } = p.data;
  const res = await attempt(() => repo.raiseChange(requestId, c));
  if (res.error) return res;
  const [w, me] = await Promise.all([work(repo, requestId), repo.me()]);
  if (w && me) await notify.changeRaised(w, "supplier", me.id, c.description);
  return { ok: "Change request sent. The price and dates only change if the customer approves." };
}

export async function respondChangeAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await supplier();
  const p = z.object({ requestId: id, changeId: id, decision: z.enum(["approve", "reject"]) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  const approve = p.data.decision === "approve";
  const res = await attempt(() => repo.respondChange(p.data.changeId, approve));
  if (res.error) return res;
  const [w, me] = await Promise.all([work(repo, p.data.requestId), repo.me()]);
  if (w && me) await notify.changeAnswered(w, "customer", me.id, approve);
  return { ok: approve ? "Change accepted. The agreed price and dates are updated." : "Change rejected. The job carries on as agreed." };
}

// ---------- Standard packages ----------
const PackageSchema = z.object({
  id: z.union([id, z.literal("")]).optional().transform((v) => v || undefined),
  category: z.enum(CATEGORIES as [string, ...string[]], { message: "Pick a service" }),
  name: z.string().trim().min(3, "Give the package a name").max(90),
  summary: z.string().trim().max(400),
  deliverables: lines("deliverable", 1),
  acceptance: lines("sign-off point"),
  turnaroundDays: z.coerce.number().int().min(1, "Turnaround must be at least a day").max(365),
  supplierPrice: z.coerce.number().positive("Enter your price").max(1_000_000),
  active: z.literal("yes").optional().transform(Boolean),
});

export async function savePackageAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await supplier();
  const p = PackageSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  const me = await repo.me();
  if (!me?.categories.includes(p.data.category)) return { error: "You can only add packages for services you offer." };
  return attempt(
    () => repo.savePackage(p.data),
    "Package saved. SMB confirms the price before the “Sample price” label comes off."
  );
}

// ---------- Terms of business ----------
const MAX_PDF = 10 * 1024 * 1024;
const TermsSchema = z.object({
  kind: z.enum(["terms", "engagement_letter"]),
  version: z.string().trim().min(1, "Give this version a number, such as 1.0").max(20),
  format: z.enum(["typed", "pdf"]),
  body: z.string().trim().max(50_000).optional(),
});

export async function addTermsAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await supplier();
  const p = TermsSchema.safeParse({ kind: form.get("kind"), version: form.get("version"), format: form.get("format"), body: form.get("body") ?? undefined });
  if (!p.success) return { error: firstIssue(p.error) };
  let file: { name: string; bytes: ArrayBuffer } | null = null;
  if (p.data.format === "pdf") {
    const f = form.get("file");
    if (!(f instanceof File) || f.size === 0) return { error: "Choose a PDF to upload." };
    if (f.size > MAX_PDF) return { error: "The PDF must be 10 MB or smaller." };
    const bytes = await f.arrayBuffer();
    // Check it really is a PDF, not just named like one.
    if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") return { error: "That file isn’t a PDF." };
    file = { name: f.name.slice(0, 120) || "terms.pdf", bytes };
  } else if (!p.data.body || p.data.body.length < 20) {
    return { error: "Type or paste your terms." };
  }
  return attempt(
    () => repo.addTerms({ kind: p.data.kind, version: p.data.version, body: file ? null : (p.data.body ?? null), file }),
    "Saved. New quotes will carry this version; earlier quotes keep the version they were sent with."
  );
}
