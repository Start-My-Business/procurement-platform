"use server";
// Every function here can be called directly over the network, so each one
// checks the session and validates its input before touching data.
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod/v4";
import { draftScope, matchSuppliers, type AiResult, type DraftScope } from "@/lib/ai";
import { CATEGORIES, cleanWeights, today, type Match, type Supplier } from "@/lib/procurement/domain";
import { getRepo } from "@/lib/procurement/repo";
import { requireCustomer } from "@/lib/session";

export type ActionResult = { error?: string };

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date");
const optDate = z.union([isoDate, z.literal("")]).transform((v) => v || null);
const optMoney = z.union([z.coerce.number().positive().max(10_000_000), z.literal("")]).transform((v) => (v === "" ? null : v));
const lines = z.array(z.string().trim().min(1).max(300)).max(15);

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
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  return draftScope(parsed.data);
}

const ScopeSchema = z.object({
  title: z.string().trim().min(3).max(90),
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
  const session = await requireCustomer();
  const b = BriefSchema.safeParse(brief);
  const s = ScopeSchema.safeParse(scope);
  if (!b.success) return { error: b.error.issues[0].message };
  if (!s.success) return { error: s.error.issues[0].message };
  const suppliers = await (await getRepo(session)).listSuppliers();
  const result = await matchSuppliers({ ...b.data, ...s.data, suppliers });
  return { ...result, suppliers };
}

const SendSchema = z.object({
  brief: BriefSchema,
  scope: ScopeSchema,
  invites: z
    .array(z.object({ supplierId: z.string().min(1), fit: z.number().nullable(), reason: z.string().max(300).nullable() }))
    .min(1, "Pick at least one supplier")
    .max(10),
  quoteDeadline: isoDate,
  message: z.string().trim().max(3000),
});

export async function createRequestAction(input: z.input<typeof SendSchema>): Promise<ActionResult> {
  const session = await requireCustomer();
  const p = SendSchema.safeParse(input);
  if (!p.success) return { error: p.error.issues[0].message };
  if (p.data.quoteDeadline < today()) return { error: "The quote deadline can’t be in the past." };

  const repo = await getRepo(session);
  const approved = new Set((await repo.listSuppliers()).map((s) => s.id));
  if (p.data.invites.some((i) => !approved.has(i.supplierId))) return { error: "One of the suppliers is no longer approved." };

  const { brief, scope } = p.data;
  const id = await repo.createRequest({
    title: scope.title,
    category: brief.category,
    need: brief.need,
    budget: brief.budget,
    neededBy: brief.neededBy,
    scope: { summary: scope.summary, deliverables: scope.deliverables, acceptance: scope.acceptance, assumptions: scope.assumptions, questions: scope.questions },
    weights: cleanWeights(scope.weights),
    quoteDeadline: p.data.quoteDeadline,
    message: p.data.message,
    invites: p.data.invites.map((i) => ({ ...i, status: "Invited" })),
  });
  // TODO: email each invited supplier (e.g. with Resend) once the supplier portal exists.
  redirect(`/procurement/requests/${id}?sent=${p.data.invites.length}`);
}

// ---------- Request page ----------
const QuoteSchema = z
  .object({
    requestId: z.string().min(1),
    supplierId: z.string().min(1, "Pick the supplier"),
    price: z.coerce.number().positive("Enter the quoted price").max(10_000_000),
    startDate: isoDate,
    finishDate: isoDate,
    notes: z.string().trim().max(1000).transform((v) => v || null),
  })
  .refine((q) => q.finishDate >= q.startDate, { message: "The finish date must be after the start date" });

export async function recordQuoteAction(_: ActionResult, form: FormData): Promise<ActionResult> {
  const session = await requireCustomer();
  const p = QuoteSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0].message };
  const repo = await getRepo(session);
  const r = await repo.getRequest(p.data.requestId);
  if (!r) return { error: "Request not found." };
  if (r.status !== "quotes") return { error: "This request is no longer taking quotes." };
  if (!r.invites.some((i) => i.supplierId === p.data.supplierId)) return { error: "That supplier wasn’t invited." };
  const { requestId, ...quote } = p.data;
  await repo.recordQuote(requestId, quote);
  refresh();
  return {};
}

export async function awardAction(form: FormData) {
  const session = await requireCustomer();
  const p = z.object({ requestId: z.string().min(1), supplierId: z.string().min(1) }).parse(Object.fromEntries(form));
  await (await getRepo(session)).award(p.requestId, p.supplierId);
  refresh();
}

export async function toggleMilestoneAction(requestId: string, milestoneId: string, done: boolean) {
  const session = await requireCustomer();
  z.object({ requestId: z.string().min(1), milestoneId: z.string().min(1), done: z.boolean() }).parse({ requestId, milestoneId, done });
  await (await getRepo(session)).setMilestone(requestId, milestoneId, done);
  refresh();
}

const RatingSchema = z.object({
  requestId: z.string().min(1),
  quality: z.coerce.number().int().min(1, "Rate the quality").max(5),
  satisfaction: z.coerce.number().int().min(1, "Rate your satisfaction").max(5),
  onTime: z.enum(["yes", "no"]).transform((v) => v === "yes"),
  comment: z.string().trim().max(1000).optional(),
});

export async function completeAction(_: ActionResult, form: FormData): Promise<ActionResult> {
  const session = await requireCustomer();
  const p = RatingSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0].message };
  const { requestId, ...rating } = p.data;
  await (await getRepo(session)).complete(requestId, rating);
  refresh();
  return {};
}

export async function cancelAction(form: FormData) {
  const session = await requireCustomer();
  const id = z.string().min(1).parse(form.get("requestId"));
  await (await getRepo(session)).cancel(id);
  refresh();
}

