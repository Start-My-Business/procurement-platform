"use server";
// Every function here can be called directly over the network, so each one checks the session
// and validates its input. The repo (database functions in Supabase) checks the caller may act
// on that request and that it's in the right state.
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod/v4";
import type { FormState } from "@/components/action-form";
import { compareTerms, draftScope, explainQuotes, matchSuppliers, type AiResult, type DraftScope, type TermsComparison } from "@/lib/ai";
import { CATEGORIES, cleanWeights, scoreQuotes, today, type Match, type PackageOffer, type Supplier } from "@/lib/procurement/domain";
import { notify } from "@/lib/procurement/notify";
import { ActionError, getRepo, getTermsFile, type ProcurementRepo } from "@/lib/procurement/repo";
import { linkFindingQuietly } from "@/lib/audit/link";
import { linkConciergeQuietly } from "@/lib/concierge/run";
import { linkRoadmapQuietly } from "@/lib/toolkit/link";
import { requireCustomer, type Session } from "@/lib/session";

const id = z.string().trim().min(1).max(64);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date");
const optDate = z.union([isoDate, z.literal("")]).transform((v) => v || null);
const optMoney = z.union([z.coerce.number().positive().max(10_000_000), z.literal("")]).transform((v) => (v === "" ? null : v));
const lines = z.array(z.string().trim().min(1).max(300)).max(15);
const ticked = z.literal("yes").optional().transform(Boolean);

const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form and try again.";

/** Runs a change and turns a user-safe refusal into a message under the form. */
async function attempt(fn: () => Promise<void | string>): Promise<FormState> {
  try {
    const ok = await fn();
    refresh();
    return ok ? { ok } : {};
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
}

async function customer(): Promise<{ session: Session; repo: ProcurementRepo }> {
  const session = await requireCustomer();
  return { session, repo: await getRepo(session) };
}

// ---------- New request wizard ----------
const BriefSchema = z.object({
  category: z.enum(CATEGORIES as [string, ...string[]], { message: "Pick a service" }),
  need: z.string().trim().min(12, "Describe what you need in a sentence or two").max(3000),
  budget: optMoney,
  neededBy: optDate,
});
/** What the wizard form holds: everything as typed, before validation. */
export type Brief = { category: string; need: string; budget: string; neededBy: string };

export async function draftScopeAction(brief: Brief): Promise<AiResult<DraftScope> | { error: string }> {
  await requireCustomer();
  const parsed = BriefSchema.safeParse(brief);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  return draftScope(parsed.data);
}

/** Standard packages for a service, in customer prices. */
export async function listPackagesAction(category: string): Promise<PackageOffer[]> {
  const { repo } = await customer();
  const c = z.enum(CATEGORIES as [string, ...string[]]).safeParse(category);
  return c.success ? repo.listPackages(c.data) : [];
}

const ScopeSchema = z.object({
  title: z.string().trim().min(3, "Give the request a title").max(90),
  summary: z.string().trim().max(1000),
  deliverables: lines.min(1, "Add at least one deliverable"),
  acceptance: lines,
  assumptions: lines,
  questions: lines,
  weights: z.object({ time: z.number(), cost: z.number(), quality: z.number(), satisfaction: z.number() }),
});

export async function matchSuppliersAction(
  brief: Brief,
  scope: z.input<typeof ScopeSchema>
): Promise<(AiResult<Match[]> & { suppliers: Supplier[] }) | { error: string }> {
  const { repo } = await customer();
  const b = BriefSchema.safeParse(brief);
  const s = ScopeSchema.safeParse(scope);
  if (!b.success) return { error: firstIssue(b.error) };
  if (!s.success) return { error: firstIssue(s.error) };
  const suppliers = await repo.listSuppliers();
  const result = await matchSuppliers({ ...b.data, ...s.data, suppliers });
  return { ...result, suppliers };
}

const SendSchema = z.object({
  brief: BriefSchema,
  scope: ScopeSchema,
  packageId: id.nullable(),
  invites: z
    .array(z.object({ supplierId: id, fit: z.number().nullable(), reason: z.string().max(300).nullable() }))
    .min(1, "Pick at least one supplier")
    .max(10),
  quoteDeadline: isoDate,
  message: z.string().trim().max(3000),
  /** Raised from a health audit finding: link the request to it. */
  findingId: id.nullable().optional(),
  /** Raised from a startup roadmap stage ("stage.service"): link the request to it. */
  roadmap: z.string().max(60).nullable().optional(),
  /** Raised with "Let's fix this" from a concierge task: note the request on the task. */
  concierge: z.string().max(40).nullable().optional(),
});

export async function createRequestAction(input: z.input<typeof SendSchema>): Promise<{ error?: string }> {
  const { session, repo } = await customer();
  const p = SendSchema.safeParse(input);
  if (!p.success) return { error: firstIssue(p.error) };
  if (p.data.quoteDeadline < today()) return { error: "The quote deadline can’t be in the past." };

  const approved = new Set((await repo.listSuppliers()).map((s) => s.id));
  if (p.data.invites.some((i) => !approved.has(i.supplierId))) return { error: "One of the suppliers is no longer approved." };

  const { brief, scope } = p.data;
  let requestId: string;
  try {
    requestId = await repo.createRfq({
      title: scope.title,
      category: brief.category,
      need: brief.need,
      budget: brief.budget,
      neededBy: brief.neededBy,
      scope: { summary: scope.summary, deliverables: scope.deliverables, acceptance: scope.acceptance, assumptions: scope.assumptions, questions: scope.questions },
      weights: cleanWeights(scope.weights),
      quoteDeadline: p.data.quoteDeadline,
      message: p.data.message,
      packageId: p.data.packageId,
      invites: p.data.invites,
    });
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
  await linkFindingQuietly(session, p.data.findingId, requestId);
  await linkRoadmapQuietly(session, p.data.roadmap, requestId);
  await linkConciergeQuietly(session, p.data.concierge, requestId);
  await notify.rfqSent({ id: requestId, title: scope.title, category: brief.category, quoteDeadline: p.data.quoteDeadline }, p.data.invites.map((i) => i.supplierId));
  redirect(`/procurement/requests/${requestId}?sent=${p.data.invites.length}`);
}

// ---------- Ordering a standard package, and awarding a quote ----------
export async function orderPackageAction(_: FormState, form: FormData): Promise<FormState> {
  const { session, repo } = await customer();
  const p = z.object({ packageId: id, acceptTerms: ticked, acceptEl: ticked, findingId: id.optional(), roadmap: z.string().max(60).optional(), concierge: z.string().max(40).optional() }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  let requestId: string;
  try {
    requestId = await repo.orderPackage(p.data.packageId, { terms: p.data.acceptTerms, el: p.data.acceptEl });
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
  await linkFindingQuietly(session, p.data.findingId, requestId);
  await linkRoadmapQuietly(session, p.data.roadmap, requestId);
  await linkConciergeQuietly(session, p.data.concierge, requestId);
  const r = await repo.getRequest(requestId);
  if (r?.awardedTo) await notify.awarded({ id: r.id, title: r.title, standard: true }, r.awardedTo);
  redirect(`/procurement/requests/${requestId}?ordered=1`);
}

export async function awardAction(_: FormState, form: FormData): Promise<FormState> {
  const { repo } = await customer();
  const p = z.object({ requestId: id, supplierId: id, acceptTerms: ticked, acceptEl: ticked }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  try {
    await repo.award(p.data.requestId, p.data.supplierId, { terms: p.data.acceptTerms, el: p.data.acceptEl });
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
  const r = await repo.getRequest(p.data.requestId);
  if (r) await notify.awarded({ id: r.id, title: r.title, standard: false }, p.data.supplierId);
  redirect(`/procurement/requests/${p.data.requestId}?awarded=1`);
}

export async function cancelAction(_: FormState, form: FormData): Promise<FormState> {
  const { repo } = await customer();
  const p = z.object({ requestId: id }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  return attempt(async () => {
    await repo.cancel(p.data.requestId);
    return "Request cancelled. The suppliers can see it’s closed.";
  });
}

// ---------- Delivery ----------
export async function acceptMilestoneAction(_: FormState, form: FormData): Promise<FormState> {
  const { repo } = await customer();
  const p = z.object({ milestoneId: id }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  return attempt(() => repo.acceptMilestone(p.data.milestoneId));
}

const ReturnSchema = z.object({
  requestId: id,
  milestoneId: id,
  category: z.enum(["supplier_error", "client_change"], { message: "Say why it’s going back" }),
  reason: z.string().trim().min(5, "Say what needs to change").max(1000),
});

export async function returnMilestoneAction(_: FormState, form: FormData): Promise<FormState> {
  const { repo } = await customer();
  const p = ReturnSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  const res = await attempt(() => repo.returnMilestone(p.data.milestoneId, p.data.category, p.data.reason));
  if (!res.error) {
    const r = await repo.getRequest(p.data.requestId);
    const m = r?.milestones.find((x) => x.id === p.data.milestoneId);
    if (r?.awardedTo && m) await notify.milestoneReturned(r, r.awardedTo, m.label, p.data.reason);
  }
  return res.error ? res : { ok: "Returned to the supplier for revision." };
}

const ChangeSchema = z
  .object({
    requestId: id,
    description: z.string().trim().min(5, "Describe the change").max(2000),
    newPrice: optMoney,
    newFinish: optDate,
  })
  .refine((c) => c.newPrice != null || c.newFinish != null || c.description.length > 0, { message: "Describe the change" });

export async function raiseChangeAction(_: FormState, form: FormData): Promise<FormState> {
  const { repo } = await customer();
  const p = ChangeSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  if (p.data.newFinish && p.data.newFinish < today()) return { error: "The new finish date can’t be in the past." };
  const { requestId, ...c } = p.data;
  const res = await attempt(() => repo.raiseChange(requestId, c));
  if (res.error) return res;
  const r = await repo.getRequest(requestId);
  if (r?.awardedTo) await notify.changeRaised(r, "customer", r.awardedTo, c.description);
  return { ok: "Change request sent to the supplier. Nothing changes until they agree." };
}

export async function respondChangeAction(_: FormState, form: FormData): Promise<FormState> {
  const { repo } = await customer();
  const p = z.object({ requestId: id, changeId: id, decision: z.enum(["approve", "reject"]) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  const approve = p.data.decision === "approve";
  const res = await attempt(() => repo.respondChange(p.data.changeId, approve));
  if (res.error) return res;
  const r = await repo.getRequest(p.data.requestId);
  if (r?.awardedTo) await notify.changeAnswered(r, "supplier", r.awardedTo, approve);
  return { ok: approve ? "Change approved. The agreed price and dates are updated." : "Change rejected. The job carries on as agreed." };
}

const SignOffSchema = z.object({
  requestId: id,
  time: z.coerce.number().int().min(1, "Rate time").max(5),
  cost: z.coerce.number().int().min(1, "Rate cost").max(5),
  quality: z.coerce.number().int().min(1, "Rate quality").max(5),
  comment: z.string().trim().max(1000).optional().transform((v) => v || null),
});

export async function signOffAction(_: FormState, form: FormData): Promise<FormState> {
  const { repo } = await customer();
  const p = SignOffSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  const { requestId, comment, ...scores } = p.data;
  const res = await attempt(() => repo.signOff(requestId, scores, comment));
  if (res.error) return res;
  const r = await repo.getRequest(requestId);
  if (r?.awardedTo) await notify.signedOff(r, r.awardedTo);
  return { ok: "Signed off. Thanks for rating the supplier." };
}

// ---------- Claude helpers on the quotes ----------
async function requestWithSuppliers(requestId: string) {
  const { repo } = await customer();
  const rid = id.parse(requestId);
  const [r, suppliers] = await Promise.all([repo.getRequest(rid), repo.listSuppliers()]);
  if (!r) throw new ActionError("Request not found.");
  return { repo, r, suppliers };
}

export async function explainQuotesAction(requestId: string): Promise<AiResult<string> | { error: string }> {
  try {
    const { r, suppliers } = await requestWithSuppliers(requestId);
    return explainQuotes({ quotes: scoreQuotes(r, suppliers), weights: r.weights, neededBy: r.neededBy, budget: r.budget });
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
}

/** Null when Claude isn't connected: the page's side-by-side list is the fallback. */
export async function compareTermsAction(requestId: string): Promise<AiResult<TermsComparison> | null | { error: string }> {
  try {
    const { repo, r, suppliers } = await requestWithSuppliers(requestId);
    const session = await requireCustomer();
    const terms = await repo.getTerms(r.quotes.flatMap((q) => [q.termsId, q.elId]).filter((x): x is string => !!x));
    const byId = new Map(terms.map((t) => [t.id, t]));
    const input = await Promise.all(
      r.quotes.map(async (q) => {
        const t = q.termsId ? byId.get(q.termsId) : undefined;
        const el = q.elId ? byId.get(q.elId) : undefined;
        const pdf = t?.hasFile ? ((await getTermsFile(session, t.id))?.bytes ?? null) : null;
        return {
          supplierName: suppliers.find((s) => s.id === q.supplierId)?.name ?? "Supplier",
          terms: t ? { version: t.version, text: t.body, pdf } : null,
          el: el ? { version: el.version, text: el.body } : null,
        };
      })
    );
    return compareTerms(input);
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
}
