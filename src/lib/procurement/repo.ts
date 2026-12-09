import "server-only";
import type { MonitorJob } from "@/lib/compliance/domain";
import { isDemoMode } from "@/lib/env";
import type { Session } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { demoProcurement } from "./demo-store";
import { ActionError } from "./errors";
import {
  cleanWeights,
  markupFor,
  withMarkup,
  type ChangeRequest,
  type MarkupRule,
  type Milestone,
  type PackageBase,
  type PackageOffer,
  type ProcurementRequest,
  type Rating,
  type ReturnCategory,
  type Scope,
  type Supplier,
  type SupplierPackage,
  type Terms,
  type TermsKind,
  type Weights,
} from "./domain";
import type { SupplierWork } from "./supplier";

// ---------------------------------------------------------------------------
// What the pages need. Each has a Supabase implementation (below) and a demo one
// (demo-store.ts). Both enforce the same rules; in Supabase the database functions do it.
// ---------------------------------------------------------------------------

export { ActionError };

export type NewRfq = {
  title: string;
  category: string;
  need: string;
  budget: number | null;
  neededBy: string | null;
  scope: Scope;
  weights: Weights;
  quoteDeadline: string;
  message: string;
  packageId: string | null;
  invites: { supplierId: string; fit: number | null; reason: string | null }[];
};
export type Acceptance = { terms: boolean; el: boolean };
export type ChangeInput = { description: string; newPrice: number | null; newFinish: string | null };
export type Scores = { time: number; cost: number; quality: number };
export type CurrentTerms = { terms: Terms | null; el: Terms | null };

/** The customer's side of procurement, priced in customer prices only. */
export interface ProcurementRepo {
  listSuppliers(): Promise<Supplier[]>;
  listRequests(): Promise<ProcurementRequest[]>;
  getRequest(id: string): Promise<ProcurementRequest | null>;
  listPackages(category?: string): Promise<PackageOffer[]>;
  /** A supplier's newest terms and engagement letter, shown before ordering or awarding. */
  currentTerms(supplierId: string): Promise<CurrentTerms>;
  getTerms(ids: string[]): Promise<Terms[]>;
  createRfq(input: NewRfq): Promise<string>;
  orderPackage(packageId: string, accept: Acceptance): Promise<string>;
  award(requestId: string, supplierId: string, accept: Acceptance): Promise<void>;
  cancel(requestId: string): Promise<void>;
  acceptMilestone(milestoneId: string): Promise<void>;
  returnMilestone(milestoneId: string, category: ReturnCategory, reason: string): Promise<void>;
  raiseChange(requestId: string, c: ChangeInput): Promise<void>;
  respondChange(changeId: string, approve: boolean): Promise<void>;
  signOff(requestId: string, scores: Scores, comment: string | null): Promise<void>;
}

export type SupplierEntry = Supplier & { orgId: string | null };
export type PackageInput = {
  id?: string;
  category: string;
  name: string;
  summary: string;
  deliverables: string[];
  acceptance: string[];
  turnaroundDays: number;
  supplierPrice: number;
  active: boolean;
};
export type TermsInput = { kind: TermsKind; version: string; body: string | null; file: { name: string; bytes: ArrayBuffer } | null };

/** The supplier's side: their RFQs and jobs, packages and terms, in supplier prices. */
export interface SupplierRepo {
  me(): Promise<SupplierEntry | null>;
  listWork(): Promise<SupplierWork[]>;
  /** The markup rules that apply to this supplier (their pre-agreed platform fee). */
  markupRules(): Promise<MarkupRule[]>;
  listPackages(): Promise<SupplierPackage[]>;
  savePackage(p: PackageInput): Promise<void>;
  /** Every version, newest first. */
  listTerms(): Promise<Terms[]>;
  addTerms(t: TermsInput): Promise<void>;
  submitQuote(requestId: string, q: { price: number; startDate: string; finishDate: string; notes: string | null }): Promise<void>;
  declineQuote(requestId: string): Promise<void>;
  submitMilestone(milestoneId: string, note: string | null): Promise<void>;
  raiseChange(requestId: string, c: ChangeInput): Promise<void>;
  respondChange(changeId: string, approve: boolean): Promise<void>;
}

export type StaffPackage = SupplierPackage & { supplierName: string; customerPrice: number };
export type StaffRequest = {
  id: string;
  title: string;
  orgName: string;
  category: string;
  status: ProcurementRequest["status"];
  scopeType: ProcurementRequest["scopeType"];
  supplierName: string | null;
  customerPrice: number | null;
  supplierPrice: number | null;
  createdAt: string;
};

/** Staff console: markup, package price confirmation, every request. */
export interface StaffProcurementRepo {
  listMarkupRules(): Promise<MarkupRule[]>;
  saveMarkupRule(r: { id?: string; supplierId: string | null; category: string | null; percent: number; note: string | null }): Promise<void>;
  deleteMarkupRule(id: string): Promise<void>;
  listAllPackages(): Promise<StaffPackage[]>;
  setPackageConfirmed(id: string, confirmed: boolean): Promise<void>;
  listAllRequests(): Promise<StaffRequest[]>;
  listAllSuppliers(): Promise<SupplierEntry[]>;
  /** Every request with what customer monitoring needs (spend, ratings, rework, changes). */
  listMonitorJobs(): Promise<CustomerJob[]>;
}

export type CustomerJob = MonitorJob & { orgId: string };

export type TermsFile = { name: string; bytes: ArrayBuffer };

export async function getRepo(session: Session): Promise<ProcurementRepo> {
  return isDemoMode ? demoProcurement(session).customer() : supabaseCustomer(session);
}
export async function getSupplierRepo(session: Session): Promise<SupplierRepo> {
  return isDemoMode ? demoProcurement(session).supplier() : supabaseSupplier(session);
}
export async function getStaffProcurementRepo(session: Session): Promise<StaffProcurementRepo> {
  return isDemoMode ? demoProcurement(session).staff() : supabaseStaff();
}
/** A terms PDF, if the signed-in person may read it. */
export async function getTermsFile(session: Session, termsId: string): Promise<TermsFile | null> {
  return isDemoMode ? demoProcurement(session).termsFile(termsId) : supabaseTermsFile(termsId);
}

// ---------------------------------------------------------------------------
// Supabase. Row-level security limits what each query returns; every change goes through a
// database function that checks the caller and the request's state.
// ---------------------------------------------------------------------------
type Row = Record<string, unknown>;
type DbError = { message: string; code?: string } | null;
const num = (v: unknown) => (v == null ? null : Number(v));
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

function check<T>(res: { data: T; error: DbError }): T {
  if (!res.error) return res.data;
  // Our database functions raise plain-English messages (code P0001); anything else is a bug or
  // a permissions refusal, so don't show its details.
  if (res.error.code === "P0001") throw new ActionError(res.error.message);
  if (res.error.code === "42501") throw new ActionError(/not found/i.test(res.error.message) ? res.error.message : "You can’t do that.");
  console.error("procurement db error", res.error);
  throw new Error(res.error.message);
}

export const toSupplier = (r: Row): Supplier => ({
  id: r.id as string,
  name: r.name as string,
  categories: (r.categories as string[]) ?? [],
  quality: num(r.quality),
  onTimePct: num(r.on_time_pct),
  csat: num(r.csat),
  jobs: Number(r.jobs ?? 0),
  typicalDays: num(r.typical_days),
  priceBand: (r.price_band as string) ?? null,
  location: (r.location as string) ?? null,
  notes: (r.notes as string) ?? null,
  regulatedBy: (r.regulated_by as string) ?? null,
  approved: Boolean(r.approved),
  tier: (r.tier as Supplier["tier"]) ?? null,
  suspendedAt: (r.suspended_at as string) ?? null,
  matchable: [],
  kpiTime: num(r.kpi_time),
  kpiQuality: num(r.kpi_quality),
  kpiCost: num(r.kpi_cost),
});
const toEntry = (r: Row): SupplierEntry => ({ ...toSupplier(r), orgId: (r.org_id as string) ?? null });
/** Adds the services each supplier can take new work for today (public.matchable_suppliers()). */
function withMatchable<T extends Supplier>(list: T[], rows: Row[] | null): T[] {
  const m = new Map((rows ?? []).map((r) => [r.supplier_id as string, (r.categories as string[]) ?? []]));
  return list.map((s) => ({ ...s, matchable: m.get(s.id) ?? [] }));
}

const toTerms = (r: Row): Terms => ({
  id: r.id as string,
  supplierId: r.supplier_id as string,
  kind: r.kind as TermsKind,
  version: r.version as string,
  body: (r.body as string) ?? null,
  fileName: (r.file_name as string) ?? null,
  hasFile: Boolean(r.file_path),
  createdAt: r.created_at as string,
});

const toMilestone = (m: Row): Milestone => ({
  id: m.id as string,
  position: Number(m.position),
  label: m.label as string,
  status: m.status as Milestone["status"],
  note: (m.supplier_note as string) ?? null,
  submittedAt: (m.submitted_at as string) ?? null,
  acceptedAt: (m.accepted_at as string) ?? null,
});

const toRating = (v: unknown): Rating | null => {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  return {
    time: Number(r.time ?? 0),
    cost: Number(r.cost ?? 0),
    quality: Number(r.quality ?? 0),
    satisfaction: Number(r.satisfaction ?? 0),
    onTime: r.onTime !== false,
    comment: (r.comment as string) ?? null,
  };
};

const REQUEST_SELECT = [
  "*",
  "request_invites(supplier_id, status, fit, reason, responded_at)",
  "quotes(supplier_id, customer_price, start_date, finish_date, notes, submitted_at, on_time, terms_id, el_id)",
  "milestones(id, position, label, status, supplier_note, submitted_at, accepted_at)",
  "return_events(id, milestone_id, milestone_label, category, reason, created_at)",
  "change_requests(id, raised_by, description, new_customer_price, new_finish, status, created_at, responded_at)",
  "request_terms_acceptances(terms_id, el_id, accepted_at, wording)",
].join(", ");

const toRequest = (r: Row): ProcurementRequest => {
  const acc = one(r.request_terms_acceptances as Row | Row[]);
  return {
    id: r.id as string,
    title: r.title as string,
    category: r.category as string,
    need: r.need as string,
    budget: num(r.budget),
    neededBy: (r.needed_by as string) ?? null,
    scope: r.scope as Scope,
    weights: cleanWeights(r.weights as Weights),
    status: r.status as ProcurementRequest["status"],
    scopeType: (r.scope_type as ProcurementRequest["scopeType"]) ?? "custom",
    packageId: (r.package_id as string) ?? null,
    base: (r.base as PackageBase) ?? null,
    quoteDeadline: (r.quote_deadline as string) ?? null,
    message: (r.message as string) ?? null,
    awardedTo: (r.awarded_to as string) ?? null,
    awardedPrice: num(r.awarded_price),
    baselinePrice: num(r.baseline_price),
    startDate: (r.start_date as string) ?? null,
    finishDate: (r.finish_date as string) ?? null,
    baselineFinishDate: (r.baseline_finish_date as string) ?? null,
    awardedAt: (r.awarded_at as string) ?? null,
    completedAt: (r.completed_at as string) ?? null,
    rating: toRating(r.rating),
    createdAt: r.created_at as string,
    invites: ((r.request_invites as Row[]) ?? []).map((i) => ({
      supplierId: i.supplier_id as string,
      status: i.status as string,
      fit: num(i.fit),
      reason: (i.reason as string) ?? null,
      respondedAt: (i.responded_at as string) ?? null,
    })),
    quotes: ((r.quotes as Row[]) ?? []).map((q) => ({
      supplierId: q.supplier_id as string,
      price: Number(q.customer_price),
      startDate: q.start_date as string,
      finishDate: q.finish_date as string,
      notes: (q.notes as string) ?? null,
      submittedAt: (q.submitted_at as string) ?? null,
      onTime: q.on_time !== false,
      termsId: (q.terms_id as string) ?? null,
      elId: (q.el_id as string) ?? null,
    })),
    milestones: ((r.milestones as Row[]) ?? []).map(toMilestone).sort((a, b) => a.position - b.position),
    returns: ((r.return_events as Row[]) ?? [])
      .map((e) => ({
        id: e.id as string,
        milestoneId: (e.milestone_id as string) ?? null,
        milestoneLabel: e.milestone_label as string,
        category: e.category as ReturnCategory,
        reason: e.reason as string,
        createdAt: e.created_at as string,
      }))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    changes: ((r.change_requests as Row[]) ?? [])
      .map(
        (c): ChangeRequest => ({
          id: c.id as string,
          raisedBy: c.raised_by as ChangeRequest["raisedBy"],
          description: c.description as string,
          newPrice: num(c.new_customer_price),
          newFinish: (c.new_finish as string) ?? null,
          status: c.status as ChangeRequest["status"],
          raisedAt: c.created_at as string,
          respondedAt: (c.responded_at as string) ?? null,
        })
      )
      .sort((a, b) => a.raisedAt.localeCompare(b.raisedAt)),
    termsAcceptance: acc
      ? { termsId: (acc.terms_id as string) ?? null, elId: (acc.el_id as string) ?? null, acceptedAt: acc.accepted_at as string, wording: acc.wording as string }
      : null,
  };
};

const toOffer = (r: Row): PackageOffer => ({
  id: r.id as string,
  category: r.category as string,
  name: r.name as string,
  summary: (r.summary as string) ?? "",
  deliverables: (r.deliverables as string[]) ?? [],
  acceptance: (r.acceptance as string[]) ?? [],
  turnaroundDays: Number(r.turnaround_days),
  price: Number(r.customer_price),
  sample: Boolean(r.sample),
  supplierId: r.supplier_id as string,
  supplierName: r.supplier_name as string,
});

const toPackage = (r: Row): SupplierPackage => ({
  id: r.id as string,
  category: r.category as string,
  name: r.name as string,
  summary: (r.summary as string) ?? "",
  deliverables: (r.deliverables as string[]) ?? [],
  acceptance: (r.acceptance as string[]) ?? [],
  turnaroundDays: Number(r.turnaround_days),
  supplierId: r.supplier_id as string,
  supplierPrice: Number(r.supplier_price),
  priceConfirmed: Boolean(r.price_confirmed),
  active: Boolean(r.active),
});

const toRule = (r: Row): MarkupRule => ({
  id: r.id as string,
  supplierId: (r.supplier_id as string) ?? null,
  category: (r.category as string) ?? null,
  percent: Number(r.percent),
  isPlaceholder: Boolean(r.is_placeholder),
  note: (r.note as string) ?? null,
});

function newestPerKind(rows: Terms[]): CurrentTerms {
  return { terms: rows.find((t) => t.kind === "terms") ?? null, el: rows.find((t) => t.kind === "engagement_letter") ?? null };
}

async function supabaseCustomer(session: Session): Promise<ProcurementRepo> {
  const db = await createClient();
  const rpc = async (fn: string, args: Row) => check(await db.rpc(fn, args));
  return {
    async listSuppliers() {
      const [rows, matchable] = await Promise.all([db.from("suppliers").select("*").eq("approved", true).order("name"), db.rpc("matchable_suppliers")]);
      return withMatchable((check(rows) ?? []).map(toSupplier), check(matchable) as Row[] | null);
    },
    async listRequests() {
      return (check(await db.from("procurement_requests").select(REQUEST_SELECT).order("created_at", { ascending: false })) ?? []).map((r) =>
        toRequest(r as unknown as Row)
      );
    },
    async getRequest(id) {
      const row = check(await db.from("procurement_requests").select(REQUEST_SELECT).eq("id", id).maybeSingle());
      return row ? toRequest(row as unknown as Row) : null;
    },
    async listPackages(category) {
      return ((await rpc("package_offers", { cat: category ?? null })) as Row[] | null ?? []).map(toOffer);
    },
    async currentTerms(supplierId) {
      const rows = check(await db.from("supplier_terms").select("*").eq("supplier_id", supplierId).order("created_at", { ascending: false }).limit(20));
      return newestPerKind((rows ?? []).map(toTerms));
    },
    async getTerms(ids) {
      if (!ids.length) return [];
      return (check(await db.from("supplier_terms").select("*").in("id", ids)) ?? []).map(toTerms);
    },
    async createRfq(input) {
      return (await rpc("create_rfq", { org: session.orgId, p: input })) as string;
    },
    async orderPackage(packageId, accept) {
      return (await rpc("order_package", { org: session.orgId, pkg_id: packageId, accept_terms: accept.terms, accept_el: accept.el })) as string;
    },
    async award(requestId, supplierId, accept) {
      await rpc("award_request", { req: requestId, sup: supplierId, accept_terms: accept.terms, accept_el: accept.el });
    },
    async cancel(requestId) {
      await rpc("cancel_request", { req: requestId });
    },
    async acceptMilestone(milestoneId) {
      await rpc("accept_milestone", { ms: milestoneId });
    },
    async returnMilestone(milestoneId, category, reason) {
      await rpc("return_milestone", { ms: milestoneId, cat: category, reason });
    },
    async raiseChange(requestId, c) {
      await rpc("raise_change", { req: requestId, description: c.description, new_price: c.newPrice, new_finish: c.newFinish });
    },
    async respondChange(changeId, approve) {
      await rpc("respond_change", { change: changeId, approve });
    },
    async signOff(requestId, s, comment) {
      await rpc("sign_off", { req: requestId, time_score: s.time, cost_score: s.cost, quality_score: s.quality, comment });
    },
  };
}

async function supabaseSupplier(session: Session): Promise<SupplierRepo> {
  const db = await createClient();
  const rpc = async (fn: string, args: Row) => check(await db.rpc(fn, args));
  const me = async () => {
    const [row, matchable] = await Promise.all([db.from("suppliers").select("*").eq("org_id", session.orgId).maybeSingle(), db.rpc("my_matchable_categories")]);
    const r = check(row);
    return r ? { ...toEntry(r), matchable: (check(matchable) as string[] | null) ?? [] } : null;
  };
  const myId = async () => {
    const m = await me();
    if (!m) throw new ActionError("We couldn’t find your supplier details.");
    return m.id;
  };
  return {
    me,
    async listWork() {
      return ((await rpc("supplier_work", {})) as SupplierWork[] | null) ?? [];
    },
    async markupRules() {
      return (check(await db.from("markup_rules").select("*")) ?? []).map(toRule);
    },
    async listPackages() {
      return (check(await db.from("standard_packages").select("*").order("category").order("name")) ?? []).map(toPackage);
    },
    async savePackage(p) {
      const row = {
        category: p.category, name: p.name, summary: p.summary, deliverables: p.deliverables, acceptance: p.acceptance,
        turnaround_days: p.turnaroundDays, supplier_price: p.supplierPrice, active: p.active,
      };
      if (p.id) {
        const rows = check(await db.from("standard_packages").update(row).eq("id", p.id).select("id"));
        if (!rows?.length) throw new ActionError("Package not found.");
      } else {
        check(await db.from("standard_packages").insert({ ...row, supplier_id: await myId() }));
      }
    },
    async listTerms() {
      return (check(await db.from("supplier_terms").select("*").eq("supplier_id", await myId()).order("created_at", { ascending: false })) ?? []).map(toTerms);
    },
    async addTerms(t) {
      const supplierId = await myId();
      let filePath: string | null = null;
      if (t.file) {
        // Files live under the supplier's own organisation folder (storage policies check this).
        filePath = `${session.orgId}/terms/${crypto.randomUUID()}.pdf`;
        const up = await db.storage.from("contracts").upload(filePath, t.file.bytes, { contentType: "application/pdf", upsert: false });
        if (up.error) throw new ActionError("Couldn’t upload the PDF. Try again.");
      }
      check(
        await db.from("supplier_terms").insert({
          supplier_id: supplierId, kind: t.kind, version: t.version, body: t.file ? null : t.body,
          file_path: filePath, file_name: t.file?.name ?? null, created_by: session.userId,
        })
      );
    },
    async submitQuote(requestId, q) {
      await rpc("submit_quote", { req: requestId, price: q.price, start_on: q.startDate, finish_on: q.finishDate, notes: q.notes });
    },
    async declineQuote(requestId) {
      await rpc("decline_quote", { req: requestId });
    },
    async submitMilestone(milestoneId, note) {
      await rpc("submit_milestone", { ms: milestoneId, note });
    },
    async raiseChange(requestId, c) {
      await rpc("raise_change", { req: requestId, description: c.description, new_price: c.newPrice, new_finish: c.newFinish });
    },
    async respondChange(changeId, approve) {
      await rpc("respond_change", { change: changeId, approve });
    },
  };
}

async function supabaseStaff(): Promise<StaffProcurementRepo> {
  const db = await createClient();
  return {
    async listMarkupRules() {
      return (check(await db.from("markup_rules").select("*").order("updated_at")) ?? []).map(toRule);
    },
    async saveMarkupRule(r) {
      const row = { supplier_id: r.supplierId, category: r.category, percent: r.percent, note: r.note, is_placeholder: false, updated_at: new Date().toISOString() };
      if (r.id) check(await db.from("markup_rules").update(row).eq("id", r.id));
      else check(await db.from("markup_rules").insert(row));
    },
    async deleteMarkupRule(id) {
      check(await db.from("markup_rules").delete().eq("id", id).or("supplier_id.not.is.null,category.not.is.null"));
    },
    async listAllPackages() {
      const [pkgs, rules] = await Promise.all([
        check(await db.from("standard_packages").select("*, suppliers(name)").order("category").order("name")),
        check(await db.from("markup_rules").select("*")),
      ]);
      const rs = (rules ?? []).map(toRule);
      return (pkgs ?? []).map((r: Row) => {
        const p = toPackage(r);
        return { ...p, supplierName: (one(r.suppliers as Row | Row[])?.name as string) ?? "Unknown supplier", customerPrice: withMarkup(p.supplierPrice, markupFor(rs, p.supplierId, p.category)) };
      });
    },
    async setPackageConfirmed(id, confirmed) {
      check(await db.from("standard_packages").update({ price_confirmed: confirmed }).eq("id", id));
    },
    async listAllRequests() {
      const rows = check(
        await db.from("procurement_requests").select("id, title, category, status, scope_type, awarded_price, created_at, organizations(name), suppliers(name), job_pricing(supplier_price)").order("created_at", { ascending: false }).limit(200)
      );
      return (rows ?? []).map((r: Row) => ({
        id: r.id as string,
        title: r.title as string,
        orgName: (one(r.organizations as Row | Row[])?.name as string) ?? "—",
        category: r.category as string,
        status: r.status as ProcurementRequest["status"],
        scopeType: r.scope_type as ProcurementRequest["scopeType"],
        supplierName: (one(r.suppliers as Row | Row[])?.name as string) ?? null,
        customerPrice: num(r.awarded_price),
        supplierPrice: num(one(r.job_pricing as Row | Row[])?.supplier_price),
        createdAt: r.created_at as string,
      }));
    },
    async listAllSuppliers() {
      const [rows, matchable] = await Promise.all([db.from("suppliers").select("*").order("name"), db.rpc("matchable_suppliers")]);
      return withMatchable((check(rows) ?? []).map(toEntry), check(matchable) as Row[] | null);
    },
    async listMonitorJobs() {
      const rows = check(
        await db
          .from("procurement_requests")
          .select("org_id, category, status, awarded_to, awarded_price, rating, created_at, awarded_at, completed_at, job_pricing(supplier_price), return_events(category), change_requests(id)")
      );
      return (rows ?? []).map((r: Row) => ({
        orgId: r.org_id as string,
        category: r.category as string,
        status: r.status as MonitorJob["status"],
        customerPrice: num(r.awarded_price),
        supplierPrice: num(one(r.job_pricing as Row | Row[])?.supplier_price),
        supplierId: (r.awarded_to as string | null) ?? null,
        satisfaction: num((r.rating as Row | null)?.satisfaction),
        supplierErrors: ((r.return_events as Row[] | null) ?? []).filter((e) => e.category === "supplier_error").length,
        changeRequests: ((r.change_requests as Row[] | null) ?? []).length,
        lastAt: [r.created_at, r.awarded_at, r.completed_at].filter(Boolean).sort().at(-1) as string,
      }));
    },
  };
}

async function supabaseTermsFile(termsId: string): Promise<TermsFile | null> {
  const db = await createClient();
  // Row-level security decides whether this person may read these terms at all.
  const row = check(await db.from("supplier_terms").select("file_path, file_name").eq("id", termsId).maybeSingle());
  if (!row?.file_path) return null;
  const { data, error } = await db.storage.from("contracts").download(row.file_path as string);
  if (error || !data) return null;
  return { name: (row.file_name as string) || "terms.pdf", bytes: await data.arrayBuffer() };
}
