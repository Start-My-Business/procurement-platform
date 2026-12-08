import "server-only";
import { isDemoMode } from "@/lib/env";
import type { Session } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import type { Invite, Milestone, ProcurementRequest, Quote, Rating, Scope, Supplier, Weights } from "./domain";
import { cleanWeights } from "./domain";
import { demoRepo } from "./demo-store";

export type NewRequest = {
  title: string;
  category: string;
  need: string;
  budget: number | null;
  neededBy: string | null;
  scope: Scope;
  weights: Weights;
  quoteDeadline: string;
  message: string;
  invites: Invite[];
};

/** Everything the Procurement pages need from storage. Two implementations: Supabase and demo. */
export interface ProcurementRepo {
  listSuppliers(): Promise<Supplier[]>;
  listRequests(): Promise<ProcurementRequest[]>;
  getRequest(id: string): Promise<ProcurementRequest | null>;
  createRequest(input: NewRequest): Promise<string>;
  recordQuote(requestId: string, quote: Quote): Promise<void>;
  award(requestId: string, supplierId: string): Promise<void>;
  setMilestone(requestId: string, milestoneId: string, done: boolean): Promise<void>;
  complete(requestId: string, rating: Rating): Promise<void>;
  cancel(requestId: string): Promise<void>;
}

export async function getRepo(session: Session): Promise<ProcurementRepo> {
  return isDemoMode ? demoRepo(session) : supabaseRepo(session);
}

// ---------------------------------------------------------------------------
// Supabase implementation. Row-level security limits every query to the user's
// own business, so these functions don't need to filter by organization themselves
// (inserts still set org_id explicitly).
// ---------------------------------------------------------------------------
type Row = Record<string, unknown>;
const num = (v: unknown) => (v == null ? null : Number(v));

const toSupplier = (r: Row): Supplier => ({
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
});

const REQUEST_SELECT =
  "*, request_invites(supplier_id, status, fit, reason), quotes(supplier_id, price, start_date, finish_date, notes), milestones(id, position, label, done)";

const toRequest = (r: Row): ProcurementRequest => ({
  id: r.id as string,
  title: r.title as string,
  category: r.category as string,
  need: r.need as string,
  budget: num(r.budget),
  neededBy: (r.needed_by as string) ?? null,
  scope: r.scope as Scope,
  weights: cleanWeights(r.weights as Weights),
  status: r.status as ProcurementRequest["status"],
  quoteDeadline: (r.quote_deadline as string) ?? null,
  message: (r.message as string) ?? null,
  awardedTo: (r.awarded_to as string) ?? null,
  awardedPrice: num(r.awarded_price),
  startDate: (r.start_date as string) ?? null,
  finishDate: (r.finish_date as string) ?? null,
  awardedAt: (r.awarded_at as string) ?? null,
  completedAt: (r.completed_at as string) ?? null,
  rating: (r.rating as Rating) ?? null,
  createdAt: r.created_at as string,
  invites: ((r.request_invites as Row[]) ?? []).map((i) => ({
    supplierId: i.supplier_id as string,
    status: i.status as string,
    fit: num(i.fit),
    reason: (i.reason as string) ?? null,
  })),
  quotes: ((r.quotes as Row[]) ?? []).map((q) => ({
    supplierId: q.supplier_id as string,
    price: Number(q.price),
    startDate: q.start_date as string,
    finishDate: q.finish_date as string,
    notes: (q.notes as string) ?? null,
  })),
  milestones: ((r.milestones as Row[]) ?? [])
    .map((m) => ({ id: m.id as string, position: Number(m.position), label: m.label as string, done: Boolean(m.done) }) satisfies Milestone)
    .sort((a, b) => a.position - b.position),
});

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

async function supabaseRepo(session: Session): Promise<ProcurementRepo> {
  const db = await createClient();
  return {
    async listSuppliers() {
      const rows = check(await db.from("suppliers").select("*").eq("approved", true).order("name"));
      return (rows ?? []).map(toSupplier);
    },
    async listRequests() {
      const rows = check(await db.from("procurement_requests").select(REQUEST_SELECT).order("created_at", { ascending: false }));
      return (rows ?? []).map(toRequest);
    },
    async getRequest(id) {
      const row = check(await db.from("procurement_requests").select(REQUEST_SELECT).eq("id", id).maybeSingle());
      return row ? toRequest(row) : null;
    },
    async createRequest(input) {
      const row = check(
        await db
          .from("procurement_requests")
          .insert({
            org_id: session.orgId,
            created_by: session.userId,
            title: input.title,
            category: input.category,
            need: input.need,
            budget: input.budget,
            needed_by: input.neededBy,
            scope: input.scope,
            weights: input.weights,
            quote_deadline: input.quoteDeadline,
            message: input.message,
          })
          .select("id")
          .single()
      );
      if (!row) throw new Error("Couldn’t create the request");
      const { error } = await db.from("request_invites").insert(
        input.invites.map((i) => ({ request_id: row.id, supplier_id: i.supplierId, status: "Invited", fit: i.fit, reason: i.reason }))
      );
      if (error) {
        await db.from("procurement_requests").delete().eq("id", row.id);
        throw new Error(error.message);
      }
      return row.id as string;
    },
    async recordQuote(requestId, q) {
      check(
        await db.from("quotes").upsert(
          { request_id: requestId, supplier_id: q.supplierId, price: q.price, start_date: q.startDate, finish_date: q.finishDate, notes: q.notes },
          { onConflict: "request_id,supplier_id" }
        )
      );
      check(await db.from("request_invites").update({ status: "Quoted" }).eq("request_id", requestId).eq("supplier_id", q.supplierId));
    },
    async award(requestId, supplierId) {
      // One database function so the request, invites and milestones change together.
      check(await db.rpc("award_request", { req: requestId, sup: supplierId }));
    },
    async setMilestone(requestId, milestoneId, done) {
      check(
        await db
          .from("milestones")
          .update({ done, done_at: done ? new Date().toISOString() : null })
          .eq("id", milestoneId)
          .eq("request_id", requestId)
      );
    },
    async complete(requestId, rating) {
      check(
        await db
          .from("procurement_requests")
          .update({ status: "completed", completed_at: new Date().toISOString(), rating })
          .eq("id", requestId)
          .eq("status", "underway")
      );
    },
    async cancel(requestId) {
      check(await db.from("procurement_requests").update({ status: "cancelled" }).eq("id", requestId).eq("status", "quotes"));
    },
  };
}
