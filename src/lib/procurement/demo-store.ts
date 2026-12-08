import "server-only";
import { demoLog } from "@/lib/platform/demo-events";
import type { Session } from "@/lib/session";
import { addDays, today, type ProcurementRequest, type Supplier } from "./domain";
import type { ProcurementRepo } from "./repo";

// Demo mode storage: sample data kept in server memory. It resets when the dev server
// restarts. Used only when Supabase isn't configured (see src/lib/env.ts). Each request belongs
// to one demo business, so the demo customers can't see each other's requests.

const SUPPLIERS: Supplier[] = [
  ["s1", "Ledgerline Accountants", ["Bookkeeping & accounting", "SEIS & EIS"], 4.6, 94, 4.7, 128, 10, "££", "London", "Xero partners; startups and e-commerce.", "ICAEW"],
  ["s2", "Northbook Bookkeeping", ["Bookkeeping & accounting"], 4.1, 88, 4.3, 64, 7, "£", "Manchester", "Monthly bookkeeping for sole traders and small companies.", "ACCA"],
  ["s3", "Harbour Legal", ["Legal assistance & contracts", "Trade mark"], 4.8, 91, 4.6, 97, 14, "£££", "Bristol", "Commercial contracts, shareholder agreements, IP.", "SRA"],
  ["s4", "Clearmark IP", ["Trade mark"], 4.4, 96, 4.5, 51, 21, "££", "Leeds", "UK and EU trade mark filings and oppositions.", "IPReg"],
  ["s5", "Pixel & Post", ["Website design & creation", "Logo design", "Content writing"], 4.3, 82, 4.4, 143, 21, "££", "Brighton", "WordPress and Webflow sites for service businesses.", null],
  ["s6", "Brightside Studio", ["Logo design", "Social media marketing"], 4.0, 90, 4.2, 76, 10, "£", "Remote", "Brand identities and launch campaigns.", null],
  ["s7", "Rankwise SEO", ["SEO", "Content writing"], 4.2, 85, 4.0, 58, 30, "££", "Birmingham", "Technical SEO audits and local search.", null],
  ["s8", "Stackforge Dev", ["MVP development", "Software development", "Mobile app development"], 4.5, 79, 4.4, 34, 60, "£££", "London", "React, Node and Flutter MVPs for early-stage startups.", null],
].map(([id, name, categories, quality, onTimePct, csat, jobs, typicalDays, priceBand, location, notes, regulatedBy]) => ({
  id, name, categories, quality, onTimePct, csat, jobs, typicalDays, priceBand, location, notes, regulatedBy, approved: true,
}) as Supplier);

type DemoRequest = ProcurementRequest & { orgId: string };

function seedRequests(): DemoRequest[] {
  const t = today();
  return [
    {
      orgId: "demo-org",
      id: "r-website",
      title: "New website for coffee subscription",
      category: "Website design & creation",
      need: "A 5-page website with a subscription sign-up and Stripe checkout for our coffee boxes.",
      budget: 4000,
      neededBy: addDays(t, 40),
      scope: {
        summary: "Design and build a five-page website that sells monthly coffee subscriptions. Customers sign up and pay through Stripe.",
        deliverables: ["Homepage, About, Coffees, FAQ and Contact pages", "Subscription sign-up with Stripe checkout", "Mobile-friendly design in our brand colours", "Basic SEO set-up and Google Analytics", "One hour of training on editing the site"],
        acceptance: ["A test subscription can be bought end to end", "All pages pass Google's mobile-friendly test"],
        assumptions: ["We supply product photos and copy"],
        questions: ["Do you need a customer login to manage subscriptions?"],
      },
      weights: { time: 20, cost: 35, quality: 30, satisfaction: 15 },
      status: "quotes",
      quoteDeadline: addDays(t, 2),
      message: null,
      awardedTo: null, awardedPrice: null, startDate: null, finishDate: null, awardedAt: null, completedAt: null, rating: null,
      createdAt: new Date(Date.now() - 3 * 864e5).toISOString(),
      invites: [
        { supplierId: "s5", status: "Quoted", fit: 88, reason: "Builds subscription sites for small brands." },
        { supplierId: "s8", status: "Quoted", fit: 74, reason: "Strong developers; higher price band." },
      ],
      quotes: [
        { supplierId: "s5", price: 3450, startDate: addDays(t, 3), finishDate: addDays(t, 31), notes: "Webflow build; includes 2 rounds of design changes." },
        { supplierId: "s8", price: 5200, startDate: addDays(t, 7), finishDate: addDays(t, 45), notes: "Custom Next.js build." },
      ],
      milestones: [],
    },
    {
      orgId: "demo-org",
      id: "r-books",
      title: "Monthly bookkeeping and VAT returns",
      category: "Bookkeeping & accounting",
      need: "Monthly bookkeeping in Xero and quarterly VAT returns.",
      budget: 1800,
      neededBy: addDays(t, 20),
      scope: {
        summary: "Keep our Xero books up to date each month and file quarterly VAT returns.",
        deliverables: ["Set up bank feeds and chart of accounts", "Monthly reconciliation", "Quarterly VAT return filed with HMRC", "Monthly management summary"],
        acceptance: ["Books reconciled by the 10th of each month", "VAT returns filed before the deadline"],
        assumptions: [],
        questions: [],
      },
      weights: { time: 25, cost: 35, quality: 25, satisfaction: 15 },
      status: "underway",
      quoteDeadline: addDays(t, -10),
      message: null,
      awardedTo: "s1", awardedPrice: 1650, startDate: addDays(t, -6), finishDate: addDays(t, 18),
      awardedAt: new Date(Date.now() - 6 * 864e5).toISOString(), completedAt: null, rating: null,
      createdAt: new Date(Date.now() - 14 * 864e5).toISOString(),
      invites: [
        { supplierId: "s1", status: "Awarded", fit: 92, reason: "Xero partners who specialise in startups." },
        { supplierId: "s2", status: "Not selected", fit: 81, reason: "Good value monthly bookkeeping." },
      ],
      quotes: [
        { supplierId: "s1", price: 1650, startDate: addDays(t, -6), finishDate: addDays(t, 18), notes: null },
        { supplierId: "s2", price: 1400, startDate: addDays(t, -3), finishDate: addDays(t, 27), notes: null },
      ],
      milestones: [
        { id: "m1", position: 0, label: "Set up bank feeds and chart of accounts", done: true },
        { id: "m2", position: 1, label: "Monthly reconciliation", done: false },
        { id: "m3", position: 2, label: "Quarterly VAT return filed with HMRC", done: false },
        { id: "m4", position: 3, label: "Monthly management summary", done: false },
      ],
    },
  ];
}

type Store = { suppliers: Supplier[]; requests: DemoRequest[] };
const g = globalThis as unknown as { __smbDemo?: Store };
const store = (): Store => (g.__smbDemo ??= { suppliers: SUPPLIERS, requests: seedRequests() });

const clone = <T,>(v: T): T => structuredClone(v);
const publicView = (r: DemoRequest): ProcurementRequest => {
  const { orgId, ...rest } = clone(r);
  void orgId; // stays in the store; pages never see it
  return rest;
};

/** The whole panel, including pending applicants. Platform demo data adds to it. */
export const demoSupplierList = () => store().suppliers;

export function demoRepo(session: Session): ProcurementRepo {
  // Like row-level security: a demo business only ever sees its own requests.
  const mine = () => store().requests.filter((r) => r.orgId === session.orgId);
  const find = (id: string) => {
    const r = mine().find((x) => x.id === id);
    if (!r) throw new Error("Request not found");
    return r;
  };
  const log = (r: DemoRequest, action: string, before: Partial<DemoRequest> | null, after: Partial<DemoRequest> | null) =>
    demoLog({ actorId: session.userId, actorLabel: session.email, orgId: r.orgId, entityType: "procurement_requests", entityId: r.id, action, before, after });

  return {
    async listSuppliers() {
      return clone(store().suppliers.filter((s) => s.approved));
    },
    async listRequests() {
      return [...mine()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(publicView);
    },
    async getRequest(id) {
      const r = mine().find((x) => x.id === id);
      return r ? publicView(r) : null;
    },
    async createRequest(input) {
      const id = "r-" + crypto.randomUUID().slice(0, 8);
      const r: DemoRequest = {
        ...input,
        orgId: session.orgId,
        id,
        status: "quotes",
        awardedTo: null, awardedPrice: null, startDate: null, finishDate: null, awardedAt: null, completedAt: null, rating: null,
        createdAt: new Date().toISOString(),
        quotes: [],
        milestones: [],
      };
      store().requests.push(r);
      log(r, "insert", null, { title: r.title, status: r.status });
      return id;
    },
    async recordQuote(requestId, q) {
      const r = find(requestId);
      r.quotes = r.quotes.filter((x) => x.supplierId !== q.supplierId).concat(q);
      r.invites = r.invites.map((i) => (i.supplierId === q.supplierId ? { ...i, status: "Quoted" } : i));
    },
    async award(requestId, supplierId) {
      const r = find(requestId);
      const q = r.quotes.find((x) => x.supplierId === supplierId);
      if (!q || r.status !== "quotes") throw new Error("This quote can't be awarded");
      Object.assign(r, {
        status: "underway", awardedTo: supplierId, awardedPrice: q.price, startDate: q.startDate, finishDate: q.finishDate,
        awardedAt: new Date().toISOString(),
        milestones: r.scope.deliverables.map((label, position) => ({ id: crypto.randomUUID(), position, label, done: false })),
      });
      r.invites = r.invites.map((i) => ({
        ...i,
        status: i.supplierId === supplierId ? "Awarded" : r.quotes.some((x) => x.supplierId === i.supplierId) ? "Not selected" : i.status,
      }));
      log(r, "update", { status: "quotes", awardedTo: null }, { status: "underway", awardedTo: supplierId });
    },
    async setMilestone(requestId, milestoneId, done) {
      const r = find(requestId);
      const m = r.milestones.find((x) => x.id === milestoneId);
      if (m && m.done !== done) {
        m.done = done;
        demoLog({ actorId: session.userId, actorLabel: session.email, orgId: r.orgId, entityType: "milestones", entityId: m.id, action: "update", before: { done: !done }, after: { done } });
      }
    },
    async complete(requestId, rating) {
      const r = find(requestId);
      if (r.status !== "underway") return;
      Object.assign(r, { status: "completed", completedAt: new Date().toISOString(), rating });
      log(r, "update", { status: "underway", rating: null }, { status: "completed", rating });
    },
    async cancel(requestId) {
      const r = find(requestId);
      if (r.status === "quotes") {
        r.status = "cancelled";
        log(r, "update", { status: "quotes" }, { status: "cancelled" });
      }
    },
  };
}
