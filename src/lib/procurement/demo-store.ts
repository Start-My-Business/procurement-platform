import "server-only";
import { demoMatchable } from "@/lib/compliance/demo-store";
import { demoLog } from "@/lib/platform/demo-events";
import { demoOrg } from "@/lib/platform/demo-store";
import type { Session } from "@/lib/session";
import {
  addDays,
  allAccepted,
  canReturnMilestone,
  canSubmitMilestone,
  convertChangePrice,
  DEFAULT_WEIGHTS,
  engagementWording,
  markupFor,
  needsEngagementLetter,
  DEFAULT_MARKUP_PCT,
  signOffRating,
  termsWording,
  today,
  withMarkup,
  type ChangeRequest,
  type MarkupRule,
  type Milestone,
  type PackageOffer,
  type Party,
  type ProcurementRequest,
  type Supplier,
  type SupplierPackage,
  type Terms,
} from "./domain";
import { ActionError } from "./errors";
import { computeKpis } from "./kpi";
import type { ProcurementRepo, StaffProcurementRepo, SupplierEntry, SupplierRepo, TermsFile } from "./repo";
import type { SupplierWork } from "./supplier";

// Demo mode storage: sample data kept in server memory, reset when the server restarts. Used
// only when Supabase isn't configured (src/lib/env.ts). It applies the same rules as the
// database functions in supabase/migrations, so the demo behaves like the real thing:
// customers see customer prices only, suppliers see only their own RFQs and jobs.
// Every supplier, figure and document here is a PLACEHOLDER.

const SUPPLIERS: Supplier[] = [
  ["s1", "Ledgerline Accountants", ["Bookkeeping & accounting", "SEIS & EIS"], 4.6, 94, 4.7, 128, 10, "££", "London", "Xero partners; startups and e-commerce.", "ICAEW"],
  ["s2", "Northbook Bookkeeping", ["Bookkeeping & accounting"], 4.1, 88, 4.3, 64, 7, "£", "Manchester", "Monthly bookkeeping for sole traders and small companies.", "ACCA"],
  ["s3", "Harbour Legal", ["Legal assistance & contracts", "Trade mark"], 4.8, 91, 4.6, 97, 14, "£££", "Bristol", "Commercial contracts, shareholder agreements, IP.", "SRA"],
  ["s4", "Clearmark IP", ["Trade mark"], 4.4, 96, 4.5, 51, 21, "££", "Leeds", "UK and EU trade mark filings and oppositions.", "IPReg"],
  ["s5", "Pixel & Post", ["Website design & creation", "Logo design", "Content writing"], 4.3, 82, 4.4, 143, 21, "££", "Brighton", "WordPress and Webflow sites for service businesses.", null],
  ["s6", "Brightside Studio", ["Logo design", "Social media marketing"], 4.0, 90, 4.2, 76, 10, "£", "Remote", "Brand identities and launch campaigns.", null],
  ["s7", "Rankwise SEO", ["SEO", "Content writing"], 4.2, 85, 4.0, 58, 30, "££", "Birmingham", "Technical SEO audits and local search.", null],
  ["s8", "Stackforge Dev", ["Website design & creation", "MVP development", "Software development", "Mobile app development"], 4.5, 79, 4.4, 34, 60, "£££", "London", "React, Node and Flutter MVPs for early-stage startups.", null],
  ["s10", "Kestrel Formations", ["Company formation", "Business banking setup"], 4.5, 97, 4.6, 212, 2, "£", "Cardiff", "Company formation, registered office and bank account introductions.", "HMRC AML supervised"],
].map(([id, name, categories, quality, onTimePct, csat, jobs, typicalDays, priceBand, location, notes, regulatedBy]) => ({
  id, name, categories, quality, onTimePct, csat, jobs, typicalDays, priceBand, location,
  notes: `Sample supplier (placeholder). ${notes}`, regulatedBy, approved: true, tier: null, suspendedAt: null, matchable: [], kpiTime: null, kpiQuality: null, kpiCost: null,
}) as Supplier);

type DQuote = {
  supplierId: string;
  supplierPrice: number;
  markupPct: number;
  customerPrice: number;
  startDate: string;
  finishDate: string;
  notes: string | null;
  submittedAt: string;
  onTime: boolean;
  termsId: string | null;
  elId: string | null;
};
type DChange = Omit<ChangeRequest, "newPrice"> & { newCustomerPrice: number | null; newSupplierPrice: number | null };
type DRequest = Omit<ProcurementRequest, "quotes" | "changes"> & {
  orgId: string;
  quotes: DQuote[];
  changes: DChange[];
  job: { markupPct: number; supplierPrice: number; baselineSupplierPrice: number } | null;
};
type DTerms = Terms & { bytes?: ArrayBuffer };

const uid = (p: string) => `${p}-${crypto.randomUUID().slice(0, 8)}`;
const iso = (daysFromNow: number) => new Date(Date.now() + daysFromNow * 864e5).toISOString();

function seed() {
  const t = today();
  const rules: MarkupRule[] = [
    { id: "mk-platform", supplierId: null, category: null, percent: DEFAULT_MARKUP_PCT, isPlaceholder: false, note: "Default markup: 30% (docs/DECISIONS.md B1, 11 Dec 2026)." },
  ];
  const terms: DTerms[] = [
    {
      id: "t-s5-1", supplierId: "s5", kind: "terms", version: "1.0", fileName: null, hasFile: false, createdAt: iso(-60),
      body: "Sample terms (placeholder).\n1. Payment: 50% on award, 50% on sign-off, within 14 days of invoice.\n2. Two rounds of design changes are included; more are charged at £60 an hour.\n3. Liability is capped at the fee for the job.\n4. Either side may cancel with 7 days' written notice; work done to date is charged.",
    },
    {
      id: "t-s1-1", supplierId: "s1", kind: "terms", version: "2.0", fileName: null, hasFile: false, createdAt: iso(-90),
      body: "Sample terms (placeholder).\n1. Fees are billed monthly in advance, payable within 30 days.\n2. You provide bank access and receipts by the 5th of each month.\n3. Liability is capped at three months' fees.\n4. Three months' notice to end the engagement.",
    },
    {
      id: "t-s1-el", supplierId: "s1", kind: "engagement_letter", version: "1.3", fileName: null, hasFile: false, createdAt: iso(-90),
      body: "Sample letter of engagement (placeholder).\nThis letter sets out the basis on which we will act as your accountants: monthly bookkeeping, VAT returns and a management summary. We are regulated by the ICAEW. You are responsible for the accuracy of the records you give us.",
    },
    {
      id: "t-s8-1", supplierId: "s8", kind: "terms", version: "3.1", fileName: null, hasFile: false, createdAt: iso(-30),
      body: "Sample terms (placeholder).\n1. Payment: 30% deposit, then monthly in arrears, within 30 days.\n2. Intellectual property passes to you on final payment.\n3. Liability is capped at twice the fee.\n4. 30 days' notice to cancel; the deposit is non-refundable.",
    },
    {
      id: "t-s10-1", supplierId: "s10", kind: "terms", version: "1.0", fileName: null, hasFile: false, createdAt: iso(-120),
      body: "Sample terms (placeholder).\n1. Payment in full when you order.\n2. Companies House fees are included.\n3. If Companies House rejects the name, we file again with your second choice at no charge.\n4. Liability is capped at the fee for the job.",
    },
    {
      id: "t-s10-el", supplierId: "s10", kind: "engagement_letter", version: "1.0", fileName: null, hasFile: false, createdAt: iso(-120),
      body: "Sample letter of engagement (placeholder).\nWe will act as your company formation agent and file your incorporation with Companies House. We are supervised for anti-money laundering, so we will check the identity of each director and shareholder before filing.",
    },
  ];
  const packages: SupplierPackage[] = [
    {
      id: "p-logo", supplierId: "s6", category: "Logo design", name: "Starter logo", summary: "Sample package (placeholder). A simple logo for a new business.",
      deliverables: ["Three logo concepts", "Two rounds of changes", "Final logo in colour and mono"], acceptance: ["Files supplied as SVG and PNG"],
      turnaroundDays: 10, supplierPrice: 400, priceConfirmed: false, active: true,
    },
    {
      id: "p-site", supplierId: "s5", category: "Website design & creation", name: "Five-page website", summary: "Sample package (placeholder). A mobile-friendly site on Webflow.",
      deliverables: ["Homepage, About, Services, FAQ and Contact pages", "Mobile-friendly design in your brand colours", "Contact form", "Basic SEO set-up"],
      acceptance: ["All pages pass Google's mobile-friendly test", "Contact form delivers to your inbox"],
      turnaroundDays: 21, supplierPrice: 2200, priceConfirmed: true, active: true,
    },
    {
      id: "p-books", supplierId: "s1", category: "Bookkeeping & accounting", name: "Monthly bookkeeping", summary: "Sample package (placeholder). Up to 50 transactions a month in Xero.",
      deliverables: ["Bank feeds and chart of accounts set up", "Monthly reconciliation", "Monthly management summary"], acceptance: ["Books reconciled by the 10th of each month"],
      turnaroundDays: 30, supplierPrice: 180, priceConfirmed: false, active: true,
    },
    // Phase 4: the startup toolkit's Formation stage. Placeholders (docs/DECISIONS.md P4-3).
    {
      id: "p-form-basic", supplierId: "s10", category: "Company formation", name: "Company formation: essentials", summary: "Sample package (placeholder). Register a UK private limited company.",
      deliverables: ["Company name check", "Companies House filing", "Certificate of incorporation", "Standard articles of association", "Share certificates"],
      acceptance: ["Company shows on the Companies House register", "Certificate and share certificates sent to you"],
      turnaroundDays: 2, supplierPrice: 90, priceConfirmed: false, active: true,
    },
    {
      id: "p-form-full", supplierId: "s10", category: "Company formation", name: "Company formation: all-inclusive", summary: "Sample package (placeholder). Formation plus a registered office for 12 months.",
      deliverables: ["Everything in essentials", "Registered office address for 12 months", "Director service address", "First board minutes", "Business bank account introduction"],
      acceptance: ["Company shows on the Companies House register with the registered office address", "Certificate and share certificates sent to you"],
      turnaroundDays: 3, supplierPrice: 250, priceConfirmed: false, active: true,
    },
    {
      id: "p-bank", supplierId: "s10", category: "Business banking setup", name: "Business bank account setup", summary: "Sample package (placeholder). Help choosing and opening a business account.",
      deliverables: ["Comparison of three suitable accounts", "Application checked before it’s sent", "Follow-up with the bank until the account is open"],
      acceptance: ["Account open and details sent to you"],
      turnaroundDays: 10, supplierPrice: 120, priceConfirmed: false, active: true,
    },
  ];

  const base = {
    need: "", budget: null, neededBy: null, weights: { ...DEFAULT_WEIGHTS }, status: "quotes" as const, scopeType: "custom" as const, packageId: null, base: null,
    quoteDeadline: null, message: null, awardedTo: null, awardedPrice: null, baselinePrice: null, startDate: null, finishDate: null, baselineFinishDate: null,
    awardedAt: null, completedAt: null, rating: null, invites: [], quotes: [], milestones: [], returns: [], changes: [], termsAcceptance: null, job: null,
  };
  const ms = (labels: string[], statuses: Milestone["status"][] = []): Milestone[] =>
    labels.map((label, position) => ({
      id: uid("m"), position, label, status: statuses[position] ?? "open", note: statuses[position] === "submitted" ? "Done: see the shared folder." : null,
      submittedAt: statuses[position] && statuses[position] !== "open" ? iso(-2) : null, acceptedAt: statuses[position] === "accepted" ? iso(-1) : null,
    }));
  const q = (supplierId: string, supplierPrice: number, start: number, finish: number, notes: string | null, termsId: string | null, elId: string | null = null): DQuote => ({
    supplierId, supplierPrice, markupPct: 15, customerPrice: withMarkup(supplierPrice, 15), startDate: addDays(t, start), finishDate: addDays(t, finish),
    notes, submittedAt: iso(-1), onTime: true, termsId, elId,
  });

  const requests: DRequest[] = [
    {
      ...base,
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
      quoteDeadline: addDays(t, 2),
      message: "We'd like a fixed-price quote. The full scope is attached.",
      createdAt: iso(-3),
      invites: [
        { supplierId: "s5", status: "Quoted", fit: 88, reason: "Builds subscription sites for small brands.", respondedAt: iso(-1) },
        { supplierId: "s8", status: "Quoted", fit: 74, reason: "Strong developers; higher price band.", respondedAt: iso(-1) },
      ],
      quotes: [
        q("s5", 3000, 3, 31, "Webflow build; includes 2 rounds of design changes.", "t-s5-1"),
        q("s8", 4520, 7, 45, "Custom Next.js build.", "t-s8-1"),
      ],
    },
    {
      ...base,
      orgId: "demo-org",
      id: "r-content",
      title: "Product page copy for six coffees",
      category: "Content writing",
      need: "Short, punchy descriptions for six coffees, plus an About page.",
      budget: 600,
      neededBy: addDays(t, 21),
      scope: {
        summary: "Write product descriptions for six coffees and a short About page in our brand voice.",
        deliverables: ["Six product descriptions of about 120 words", "About page of about 400 words", "One round of edits"],
        acceptance: ["Copy delivered as a Google Doc", "Each description includes tasting notes and origin"],
        assumptions: ["We supply tasting notes"], questions: [],
      },
      quoteDeadline: addDays(t, 4),
      message: "Please quote a fixed price. Thanks!",
      createdAt: iso(-1),
      invites: [
        { supplierId: "s5", status: "Invited", fit: 82, reason: "Writes copy for small consumer brands.", respondedAt: null },
        { supplierId: "s7", status: "Invited", fit: 71, reason: "SEO-led content writing.", respondedAt: null },
      ],
    },
    {
      ...base,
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
        assumptions: [], questions: [],
      },
      status: "underway",
      quoteDeadline: addDays(t, -10),
      awardedTo: "s1", awardedPrice: 1650, baselinePrice: 1650, startDate: addDays(t, -6), finishDate: addDays(t, 18), baselineFinishDate: addDays(t, 18),
      awardedAt: iso(-6),
      createdAt: iso(-14),
      invites: [
        { supplierId: "s1", status: "Awarded", fit: 92, reason: "Xero partners who specialise in startups.", respondedAt: iso(-12) },
        { supplierId: "s2", status: "Not selected", fit: 81, reason: "Good value monthly bookkeeping.", respondedAt: iso(-11) },
      ],
      quotes: [q("s1", 1435, -6, 18, null, "t-s1-1", "t-s1-el"), q("s2", 1217, -3, 27, null, null)],
      milestones: ms(["Set up bank feeds and chart of accounts", "Monthly reconciliation", "Quarterly VAT return filed with HMRC", "Monthly management summary"], ["accepted", "submitted"]),
      termsAcceptance: { termsId: "t-s1-1", elId: "t-s1-el", acceptedAt: iso(-6), wording: `${termsWording("2.0")}\n${engagementWording("1.3")}` },
      job: { markupPct: 15, supplierPrice: 1435, baselineSupplierPrice: 1435 },
    },
    {
      ...base,
      orgId: "demo-org",
      id: "r-logo",
      title: "Logo design: Logo refresh",
      category: "Logo design",
      need: "Standard package: Logo refresh",
      scope: {
        summary: "Sample package (placeholder). Refresh an existing logo.",
        deliverables: ["Two refreshed logo options", "Final files in colour and mono"], acceptance: ["Files supplied as SVG and PNG"], assumptions: [], questions: [],
      },
      status: "underway",
      scopeType: "standard",
      base: { name: "Logo refresh", summary: "Sample package (placeholder).", price: 345, deliverables: ["Two refreshed logo options", "Final files in colour and mono"], acceptance: ["Files supplied as SVG and PNG"], sample: true },
      awardedTo: "s5", awardedPrice: 345, baselinePrice: 345, startDate: addDays(t, -4), finishDate: addDays(t, 3), baselineFinishDate: addDays(t, 3),
      awardedAt: iso(-4),
      createdAt: iso(-4),
      milestones: ms(["Two refreshed logo options", "Final files in colour and mono"]),
      termsAcceptance: { termsId: "t-s5-1", elId: null, acceptedAt: iso(-4), wording: termsWording("1.0") },
      job: { markupPct: 15, supplierPrice: 300, baselineSupplierPrice: 300 },
    },
  ];
  return { suppliers: SUPPLIERS.map((s) => ({ ...s })), requests, packages, terms, rules };
}

type Store = ReturnType<typeof seed>;
const g = globalThis as unknown as { __smbDemo?: Store };
const store = (): Store => (g.__smbDemo ??= seed());
const clone = <T,>(v: T): T => structuredClone(v);

/** The whole panel, including pending applicants. Platform demo data adds to it. */
export const demoSupplierList = () => store().suppliers;
/** The demo panel's packages, for the staff supplier table (stage U1). Not a copy: callers mustn't change them. */
export const demoPackageList = () => store().packages;

const fail = (msg: string): never => {
  throw new ActionError(msg);
};
/** Like public.supplier_eligible(): approved, not suspended, documents in order for this service. */
const eligible = (supplierId: string, category: string) => Boolean(store().suppliers.find((s) => s.id === supplierId)?.approved) && demoMatchable(supplierId).includes(category);
const withMatchable = (s: Supplier): Supplier => ({ ...clone(s), matchable: s.approved ? demoMatchable(s.id) : [] });
const publicTerms = ({ bytes, ...t }: DTerms): Terms => {
  void bytes;
  return clone(t);
};
const currentOf = (supplierId: string, kind: Terms["kind"]) =>
  store().terms.filter((t) => t.supplierId === supplierId && t.kind === kind).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;

// ---------- views ----------
function customerView(r: DRequest): ProcurementRequest {
  const { orgId, job, quotes, changes, ...rest } = clone(r);
  void orgId;
  void job;
  return {
    ...rest,
    quotes: quotes.map((q) => ({
      supplierId: q.supplierId, price: q.customerPrice, startDate: q.startDate, finishDate: q.finishDate, notes: q.notes,
      submittedAt: q.submittedAt, onTime: q.onTime, termsId: q.termsId, elId: q.elId,
    })),
    changes: changes.map(({ newCustomerPrice, newSupplierPrice, ...c }) => {
      void newSupplierPrice;
      return { ...c, newPrice: newCustomerPrice };
    }),
  };
}

function supplierView(r: DRequest, supplierId: string): SupplierWork {
  const mine = r.awardedTo === supplierId;
  const inv = r.invites.find((i) => i.supplierId === supplierId);
  const q = r.quotes.find((x) => x.supplierId === supplierId);
  return clone({
    id: r.id, title: r.title, category: r.category, scope: r.scope, scopeType: r.scopeType, base: r.base, neededBy: r.neededBy,
    quoteDeadline: r.quoteDeadline, message: r.message, createdAt: r.createdAt,
    status: (r.status === "underway" || r.status === "completed") && !mine ? "not_selected" : r.status,
    invite: inv ? { status: inv.status, respondedAt: inv.respondedAt ?? null } : null,
    quote: q ? { supplierPrice: q.supplierPrice, customerPrice: q.customerPrice, markupPct: q.markupPct, startDate: q.startDate, finishDate: q.finishDate, notes: q.notes, submittedAt: q.submittedAt, onTime: q.onTime, termsId: q.termsId, elId: q.elId } : null,
    job: mine && r.job
      ? {
          customerName: demoOrg(r.orgId)?.name ?? "Customer",
          supplierPrice: r.job.supplierPrice, baselineSupplierPrice: r.job.baselineSupplierPrice, markupPct: r.job.markupPct, customerPrice: r.awardedPrice!,
          startDate: r.startDate!, finishDate: r.finishDate!, baselineFinishDate: r.baselineFinishDate!, awardedAt: r.awardedAt!, completedAt: r.completedAt,
          rating: r.rating, milestones: r.milestones, returns: r.returns,
          changes: r.changes.map(({ newCustomerPrice, newSupplierPrice, ...c }) => {
            void newCustomerPrice;
            return { ...c, newPrice: newSupplierPrice };
          }),
          termsAcceptance: r.termsAcceptance,
        }
      : null,
  });
}

// ---------- shared steps ----------
function startJob(r: DRequest, supplierId: string, supplierPrice: number, markupPct: number, customerPrice: number, start: string, finish: string) {
  Object.assign(r, {
    status: "underway", awardedTo: supplierId, awardedPrice: customerPrice, baselinePrice: customerPrice,
    startDate: start, finishDate: finish, baselineFinishDate: finish, awardedAt: new Date().toISOString(),
    milestones: r.scope.deliverables.map((label, position) => ({ id: uid("m"), position, label, status: "open", note: null, submittedAt: null, acceptedAt: null })),
    job: { markupPct, supplierPrice, baselineSupplierPrice: supplierPrice },
  });
}

function acceptance(supplierId: string, termsId: string | null, elId: string | null, accept: { terms: boolean; el: boolean }) {
  if (termsId && !accept.terms) fail("Please accept the supplier's terms of business before awarding.");
  if (elId && !accept.el) fail("Please acknowledge the engagement letter before awarding.");
  if (!termsId && !elId) return null;
  const v = (id: string | null) => store().terms.find((t) => t.id === id)?.version ?? "";
  const wording = [termsId ? termsWording(v(termsId)) : null, elId ? engagementWording(v(elId)) : null].filter(Boolean).join("\n");
  void supplierId;
  return { termsId, elId, acceptedAt: new Date().toISOString(), wording };
}

function refreshKpis(supplierId: string) {
  const s = store().suppliers.find((x) => x.id === supplierId);
  if (!s) return;
  const all = store().requests;
  const k = computeKpis(
    all
      .filter((r) => r.awardedTo === supplierId && r.status === "completed" && r.rating && r.completedAt)
      .map((r) => ({ completedAt: r.completedAt!, rating: r.rating!, supplierErrors: r.returns.filter((e) => e.category === "supplier_error").length })),
    all.flatMap((r) =>
      r.invites
        .filter((i) => i.supplierId === supplierId)
        .map((i) => ({ createdAt: r.createdAt, quoteDeadline: r.quoteDeadline, respondedAt: i.respondedAt ?? null, quoteOnTime: r.quotes.find((q) => q.supplierId === supplierId)?.onTime ?? null }))
    )
  );
  if (!k) return;
  Object.assign(s, { jobs: k.jobs, onTimePct: k.onTimePct, quality: k.quality, csat: k.csat, kpiTime: k.kpiTime, kpiQuality: k.kpiQuality });
}

// ---------- the repos ----------
export function demoProcurement(session: Session) {
  const actor = { actorId: session.userId, actorLabel: session.email };
  const log = (r: DRequest, entityType: string, entityId: string, action: string, after: Record<string, unknown> | null, before: Record<string, unknown> | null = null) =>
    demoLog({ ...actor, orgId: r.orgId, entityType, entityId, action, before, after });
  const staffLog = (entityType: string, entityId: string, action: string, after: Record<string, unknown> | null) =>
    demoLog({ ...actor, orgId: null, entityType, entityId, action, before: null, after });

  const isCustomer = session.orgType === "customer";
  const mySupplierId = session.orgType === "supplier" ? (demoOrg(session.orgId)?.supplierId ?? null) : null;

  // Like row-level security: a customer business only ever sees its own requests.
  const ownRequest = (id: string) => {
    const r = store().requests.find((x) => x.id === id && x.orgId === session.orgId);
    if (!r || !isCustomer) return fail("Request not found");
    return r;
  };
  const partyOf = (r: DRequest): Party => {
    if (isCustomer && r.orgId === session.orgId) return "customer";
    if (mySupplierId && r.awardedTo === mySupplierId) return "supplier";
    return fail("Request not found");
  };
  const findMilestone = (id: string) => {
    for (const r of store().requests) {
      const m = r.milestones.find((x) => x.id === id);
      if (m) return { r, m };
    }
    return fail("Milestone not found");
  };
  const underway = (r: DRequest) => r.status === "underway" || fail("This job isn't underway");

  const raiseChange = async (requestId: string, c: { description: string; newPrice: number | null; newFinish: string | null }) => {
    const r = store().requests.find((x) => x.id === requestId) ?? fail("Request not found");
    const who = partyOf(r);
    if (r.status !== "underway") fail("Changes can only be raised while the job is underway");
    if (!c.description.trim()) fail("Describe what's changing and why");
    if (c.newFinish && r.startDate && c.newFinish < r.startDate) fail("The new finish date can't be before the start");
    if (r.changes.some((x) => x.status === "pending" && x.raisedBy === who)) fail("You already have a change request waiting for an answer");
    const prices = c.newPrice != null ? convertChangePrice(c.newPrice, who, r.job!.markupPct) : null;
    const change: DChange = {
      id: uid("cc"), raisedBy: who, description: c.description.trim().slice(0, 2000), newCustomerPrice: prices?.customerPrice ?? null,
      newSupplierPrice: prices?.supplierPrice ?? null, newFinish: c.newFinish, status: "pending", raisedAt: new Date().toISOString(), respondedAt: null,
    };
    r.changes.push(change);
    log(r, "change_requests", change.id, "insert", { raised_by: who, description: change.description, new_customer_price: change.newCustomerPrice, new_finish: change.newFinish });
  };

  const respondChange = async (changeId: string, approve: boolean) => {
    const r = store().requests.find((x) => x.changes.some((c) => c.id === changeId)) ?? fail("Change request not found");
    const who = partyOf(r);
    const c = r.changes.find((x) => x.id === changeId)!;
    if (c.raisedBy === who) fail("The other side answers this change request");
    if (c.status !== "pending") fail("This change request has already been answered");
    underway(r);
    c.status = approve ? "approved" : "rejected";
    c.respondedAt = new Date().toISOString();
    if (approve) {
      if (c.newCustomerPrice != null) r.awardedPrice = c.newCustomerPrice;
      if (c.newFinish) r.finishDate = c.newFinish;
      if (c.newSupplierPrice != null && r.job) r.job.supplierPrice = c.newSupplierPrice;
    }
    log(r, "change_requests", c.id, "update", { status: c.status }, { status: "pending" });
  };

  const customer = (): ProcurementRepo => {
    const mine = () => store().requests.filter((r) => r.orgId === session.orgId && isCustomer);
    const offers = (category?: string): PackageOffer[] =>
      store()
        .packages.filter((p) => p.active && (!category || p.category === category))
        .flatMap((p) => {
          const s = store().suppliers.find((x) => x.id === p.supplierId && x.approved);
          if (!s || !eligible(s.id, p.category)) return [];
          return [{
            id: p.id, category: p.category, name: p.name, summary: p.summary, deliverables: p.deliverables, acceptance: p.acceptance,
            turnaroundDays: p.turnaroundDays, price: withMarkup(p.supplierPrice, markupFor(store().rules, p.supplierId, p.category)),
            sample: !p.priceConfirmed, supplierId: s.id, supplierName: s.name,
          }];
        })
        .sort((a, b) => a.price - b.price || a.name.localeCompare(b.name));
    return {
      async listSuppliers() {
        return store().suppliers.filter((s) => s.approved).map(withMatchable);
      },
      async listRequests() {
        return [...mine()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(customerView);
      },
      async getRequest(id) {
        const r = mine().find((x) => x.id === id);
        return r ? customerView(r) : null;
      },
      async listPackages(category) {
        return isCustomer ? clone(offers(category)) : [];
      },
      async currentTerms(supplierId) {
        const t = currentOf(supplierId, "terms");
        const el = currentOf(supplierId, "engagement_letter");
        return { terms: t && publicTerms(t), el: el && publicTerms(el) };
      },
      async getTerms(ids) {
        return store().terms.filter((t) => ids.includes(t.id)).map(publicTerms);
      },
      async createRfq(input) {
        if (!isCustomer) fail("Only customers can request quotes");
        const ids = input.invites.map((i) => i.supplierId);
        if (!ids.length || ids.length > 10) fail("Pick between 1 and 10 suppliers");
        const ok = new Set(store().suppliers.filter((s) => eligible(s.id, input.category)).map((s) => s.id));
        if (new Set(ids).size !== ids.length || ids.some((id) => !ok.has(id))) fail("Every supplier must be approved for this service, and picked once");
        if (input.quoteDeadline < today()) fail("The quote deadline can't be in the past");
        const pkg = input.packageId ? store().packages.find((p) => p.id === input.packageId && p.active) : undefined;
        const r: DRequest = {
          orgId: session.orgId, id: uid("r"), title: input.title, category: input.category, need: input.need, budget: input.budget, neededBy: input.neededBy,
          scope: input.scope, weights: input.weights, status: "quotes", scopeType: "custom", packageId: pkg?.id ?? null,
          base: pkg ? { name: pkg.name, summary: pkg.summary, price: withMarkup(pkg.supplierPrice, markupFor(store().rules, pkg.supplierId, pkg.category)), deliverables: pkg.deliverables, acceptance: pkg.acceptance } : null,
          quoteDeadline: input.quoteDeadline, message: input.message, awardedTo: null, awardedPrice: null, baselinePrice: null, startDate: null, finishDate: null,
          baselineFinishDate: null, awardedAt: null, completedAt: null, rating: null, createdAt: new Date().toISOString(),
          invites: input.invites.map((i) => ({ ...i, status: "Invited", respondedAt: null })), quotes: [], milestones: [], returns: [], changes: [],
          termsAcceptance: null, job: null,
        };
        store().requests.push(r);
        log(r, "procurement_requests", r.id, "insert", { title: r.title, status: r.status, invites: ids.length });
        return r.id;
      },
      async orderPackage(packageId, accept) {
        if (!isCustomer) fail("Only customers can place orders");
        const p = store().packages.find((x) => x.id === packageId && x.active);
        const s = p && store().suppliers.find((x) => x.id === p.supplierId && x.approved);
        if (!p || !s || !eligible(s.id, p.category)) return fail("This package isn't available any more");
        const pct = markupFor(store().rules, s.id, p.category);
        const price = withMarkup(p.supplierPrice, pct);
        const termsId = currentOf(s.id, "terms")?.id ?? null;
        const elId = needsEngagementLetter(p.category) ? (currentOf(s.id, "engagement_letter")?.id ?? null) : null;
        const acc = acceptance(s.id, termsId, elId, accept);
        const r: DRequest = {
          orgId: session.orgId, id: uid("r"), title: `${p.category}: ${p.name}`.slice(0, 90), category: p.category, need: `Standard package: ${p.name}`,
          budget: null, neededBy: null, scope: { summary: p.summary, deliverables: p.deliverables, acceptance: p.acceptance, assumptions: [], questions: [] },
          weights: { ...DEFAULT_WEIGHTS }, status: "quotes", scopeType: "standard", packageId: p.id,
          base: { name: p.name, summary: p.summary, price, deliverables: p.deliverables, acceptance: p.acceptance, sample: !p.priceConfirmed },
          quoteDeadline: null, message: null, awardedTo: null, awardedPrice: null, baselinePrice: null, startDate: null, finishDate: null, baselineFinishDate: null,
          awardedAt: null, completedAt: null, rating: null, createdAt: new Date().toISOString(), invites: [], quotes: [], milestones: [], returns: [], changes: [],
          termsAcceptance: acc, job: null,
        };
        startJob(r, s.id, p.supplierPrice, pct, price, today(), addDays(today(), p.turnaroundDays));
        store().requests.push(r);
        log(r, "procurement_requests", r.id, "insert", { title: r.title, status: r.status, scope_type: "standard", awarded_price: price });
        staffLog("job_pricing", r.id, "insert", { supplier_price: p.supplierPrice, markup_pct: pct });
        return r.id;
      },
      async award(requestId, supplierId, accept) {
        const r = ownRequest(requestId);
        if (r.status !== "quotes") fail("Request is not open for quotes");
        const q = r.quotes.find((x) => x.supplierId === supplierId) ?? fail("No quote from this supplier");
        if (!eligible(supplierId, r.category)) fail("This supplier can’t take on new work right now: their compliance documents need updating. Choose another quote, or try again later.");
        const acc = acceptance(supplierId, q.termsId, q.elId, accept);
        startJob(r, supplierId, q.supplierPrice, q.markupPct, q.customerPrice, q.startDate, q.finishDate);
        r.termsAcceptance = acc;
        r.invites = r.invites.map((i) => ({
          ...i,
          status: i.supplierId === supplierId ? "Awarded" : r.quotes.some((x) => x.supplierId === i.supplierId) ? "Not selected" : i.status,
        }));
        log(r, "procurement_requests", r.id, "update", { status: "underway", awarded_to: supplierId, awarded_price: q.customerPrice }, { status: "quotes" });
      },
      async cancel(requestId) {
        const r = ownRequest(requestId);
        if (r.status !== "quotes") fail("Only a request still taking quotes can be cancelled");
        r.status = "cancelled";
        log(r, "procurement_requests", r.id, "update", { status: "cancelled" }, { status: "quotes" });
      },
      async acceptMilestone(milestoneId) {
        const { r, m } = findMilestone(milestoneId);
        if (partyOf(r) !== "customer") fail("Milestone not found");
        underway(r);
        if (m.status !== "submitted") fail("The supplier hasn't marked this milestone complete yet");
        Object.assign(m, { status: "accepted", acceptedAt: new Date().toISOString() });
        log(r, "milestones", m.id, "update", { status: "accepted" }, { status: "submitted" });
      },
      async returnMilestone(milestoneId, category, reason) {
        const { r, m } = findMilestone(milestoneId);
        if (partyOf(r) !== "customer") fail("Milestone not found");
        underway(r);
        if (!canReturnMilestone(m)) fail("Only a milestone the supplier has marked complete can be returned");
        if (!reason.trim()) fail("Add a brief reason before logging the return");
        const before = m.status;
        Object.assign(m, { status: "returned", acceptedAt: null });
        const ev = { id: uid("rw"), milestoneId: m.id, milestoneLabel: m.label, category, reason: reason.trim().slice(0, 1000), createdAt: new Date().toISOString() };
        r.returns.push(ev);
        log(r, "milestones", m.id, "update", { status: "returned" }, { status: before });
        log(r, "return_events", ev.id, "insert", { category, reason: ev.reason, milestone_label: m.label });
        if (category === "client_change") {
          const now = new Date().toISOString();
          r.changes.push({ id: uid("cc"), raisedBy: "customer", description: `Client returned milestone: ${ev.reason}`.slice(0, 2000), newCustomerPrice: null, newSupplierPrice: null, newFinish: null, status: "approved", raisedAt: now, respondedAt: now });
        }
      },
      raiseChange,
      respondChange,
      async signOff(requestId, scores, comment) {
        const r = ownRequest(requestId);
        if (r.status !== "underway") fail("Only a job underway can be signed off");
        if (!allAccepted(r.milestones)) fail("Accept every milestone before signing off");
        if ([scores.time, scores.cost, scores.quality].some((n) => !Number.isInteger(n) || n < 1 || n > 5)) fail("Rate time, cost and quality from 1 to 5");
        Object.assign(r, { status: "completed", completedAt: new Date().toISOString(), rating: signOffRating(scores, r.finishDate, today(), comment) });
        log(r, "procurement_requests", r.id, "update", { status: "completed", rating: r.rating }, { status: "underway" });
        refreshKpis(r.awardedTo!);
      },
    };
  };

  const supplier = (): SupplierRepo => {
    const myId = () => mySupplierId ?? fail("We couldn't find your supplier details.");
    const invitedRequest = (id: string) => {
      const r = store().requests.find((x) => x.id === id && x.invites.some((i) => i.supplierId === mySupplierId));
      return r ?? fail("Request not found");
    };
    return {
      async me(): Promise<SupplierEntry | null> {
        const s = store().suppliers.find((x) => x.id === mySupplierId);
        return s ? { ...withMatchable(s), orgId: session.orgId } : null;
      },
      async listWork() {
        if (!mySupplierId) return [];
        return store()
          .requests.filter((r) => r.awardedTo === mySupplierId || r.invites.some((i) => i.supplierId === mySupplierId))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((r) => supplierView(r, mySupplierId));
      },
      async markupRules() {
        return clone(store().rules.filter((r) => !r.supplierId || r.supplierId === mySupplierId));
      },
      async listPackages() {
        return clone(store().packages.filter((p) => p.supplierId === mySupplierId));
      },
      async savePackage(p) {
        const sid = myId();
        if (p.id) {
          const cur = store().packages.find((x) => x.id === p.id && x.supplierId === sid) ?? fail("Package not found.");
          const priceChanged = cur.supplierPrice !== p.supplierPrice;
          Object.assign(cur, { ...p, id: cur.id, supplierId: sid, priceConfirmed: priceChanged ? false : cur.priceConfirmed });
          staffLog("standard_packages", cur.id, "update", { name: cur.name, supplier_price: cur.supplierPrice, price_confirmed: cur.priceConfirmed });
        } else {
          const n: SupplierPackage = { ...p, id: uid("p"), supplierId: sid, priceConfirmed: false };
          store().packages.push(n);
          staffLog("standard_packages", n.id, "insert", { name: n.name, supplier_price: n.supplierPrice });
        }
      },
      async listTerms() {
        return store()
          .terms.filter((t) => t.supplierId === mySupplierId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map(publicTerms);
      },
      async addTerms(t) {
        const sid = myId();
        const row: DTerms = {
          id: uid("t"), supplierId: sid, kind: t.kind, version: t.version, body: t.file ? null : t.body, fileName: t.file?.name ?? null,
          hasFile: Boolean(t.file), createdAt: new Date().toISOString(), bytes: t.file?.bytes,
        };
        store().terms.push(row);
        staffLog("supplier_terms", row.id, "insert", { kind: row.kind, version: row.version });
      },
      async submitQuote(requestId, q) {
        const sid = myId();
        const r = invitedRequest(requestId);
        if (r.status !== "quotes") fail("This request is no longer taking quotes");
        if (!eligible(sid, r.category)) fail("You can’t send quotes for this service until your compliance documents are up to date. See Compliance documents.");
        if (!(q.price > 0) || q.price > 10_000_000) fail("Enter a price");
        if (!q.startDate || !q.finishDate || q.finishDate < q.startDate) fail("Add a start date and a finish date after the start");
        const pct = markupFor(store().rules, sid, r.category);
        const prev = r.quotes.find((x) => x.supplierId === sid);
        const onTime = !r.quoteDeadline || today() <= r.quoteDeadline;
        const nq: DQuote = {
          supplierId: sid, supplierPrice: q.price, markupPct: pct, customerPrice: withMarkup(q.price, pct), startDate: q.startDate, finishDate: q.finishDate,
          notes: q.notes, submittedAt: new Date().toISOString(), onTime: (prev?.onTime ?? true) && onTime,
          termsId: currentOf(sid, "terms")?.id ?? null, elId: needsEngagementLetter(r.category) ? (currentOf(sid, "engagement_letter")?.id ?? null) : null,
        };
        r.quotes = r.quotes.filter((x) => x.supplierId !== sid).concat(nq);
        r.invites = r.invites.map((i) => (i.supplierId === sid ? { ...i, status: "Quoted", respondedAt: i.respondedAt ?? nq.submittedAt } : i));
        log(r, "quotes", `${r.id}:${sid}`, prev ? "update" : "insert", { supplier_id: sid, customer_price: nq.customerPrice, start_date: nq.startDate, finish_date: nq.finishDate });
        staffLog("quote_pricing", `${r.id}:${sid}`, "insert", { supplier_price: q.price, markup_pct: pct });
      },
      async declineQuote(requestId) {
        const sid = myId();
        const r = invitedRequest(requestId);
        if (r.status !== "quotes") fail("This request is no longer taking quotes");
        r.quotes = r.quotes.filter((x) => x.supplierId !== sid);
        r.invites = r.invites.map((i) => (i.supplierId === sid ? { ...i, status: "Declined", respondedAt: i.respondedAt ?? new Date().toISOString() } : i));
        log(r, "request_invites", `${r.id}:${sid}`, "update", { status: "Declined" });
      },
      async submitMilestone(milestoneId, note) {
        const { r, m } = findMilestone(milestoneId);
        if (partyOf(r) !== "supplier") fail("Milestone not found");
        underway(r);
        if (!canSubmitMilestone(m)) fail("This milestone is already with the customer");
        const before = m.status;
        Object.assign(m, { status: "submitted", submittedAt: new Date().toISOString(), note: note?.trim().slice(0, 1000) || null });
        log(r, "milestones", m.id, "update", { status: "submitted", supplier_note: m.note }, { status: before });
      },
      raiseChange,
      respondChange,
    };
  };

  const staff = (): StaffProcurementRepo => {
    const guard = () => session.isStaff || fail("Staff only");
    return {
      async listMarkupRules() {
        guard();
        return clone(store().rules);
      },
      async saveMarkupRule(r) {
        guard();
        const clash = store().rules.find((x) => x.id !== r.id && x.supplierId === r.supplierId && x.category === r.category);
        if (clash) fail("There's already a rule for that. Edit it instead.");
        const cur = r.id ? store().rules.find((x) => x.id === r.id) : undefined;
        if (cur) Object.assign(cur, { percent: r.percent, note: r.note, isPlaceholder: false });
        else store().rules.push({ id: uid("mk"), supplierId: r.supplierId, category: r.category, percent: r.percent, note: r.note, isPlaceholder: false });
        staffLog("markup_rules", r.id ?? "new", r.id ? "update" : "insert", { supplier_id: r.supplierId, category: r.category, percent: r.percent });
      },
      async deleteMarkupRule(id) {
        guard();
        const s = store();
        s.rules = s.rules.filter((x) => x.id !== id || (!x.supplierId && !x.category));
        staffLog("markup_rules", id, "delete", null);
      },
      async listAllPackages() {
        guard();
        return store().packages.map((p) => ({
          ...clone(p),
          supplierName: store().suppliers.find((s) => s.id === p.supplierId)?.name ?? "Unknown supplier",
          customerPrice: withMarkup(p.supplierPrice, markupFor(store().rules, p.supplierId, p.category)),
        }));
      },
      async setPackageConfirmed(id, confirmed) {
        guard();
        const p = store().packages.find((x) => x.id === id) ?? fail("Package not found.");
        p.priceConfirmed = confirmed;
        staffLog("standard_packages", id, "update", { price_confirmed: confirmed });
      },
      async listAllRequests() {
        guard();
        return [...store().requests]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((r) => ({
            id: r.id, title: r.title, orgName: demoOrg(r.orgId)?.name ?? r.orgId, category: r.category, status: r.status, scopeType: r.scopeType,
            supplierName: store().suppliers.find((s) => s.id === r.awardedTo)?.name ?? null, customerPrice: r.awardedPrice, supplierPrice: r.job?.supplierPrice ?? null,
            createdAt: r.createdAt,
          }));
      },
      async listAllSuppliers() {
        guard();
        return store().suppliers.map((s) => ({ ...withMatchable(s), orgId: null }));
      },
      async listMonitorJobs() {
        guard();
        return store().requests.map((r) => ({
          orgId: r.orgId,
          category: r.category,
          status: r.status,
          customerPrice: r.awardedPrice,
          supplierPrice: r.job?.supplierPrice ?? null,
          supplierId: r.awardedTo,
          satisfaction: r.rating?.satisfaction ?? null,
          supplierErrors: r.returns.filter((e) => e.category === "supplier_error").length,
          changeRequests: r.changes.length,
          lastAt: [r.createdAt, r.awardedAt, r.completedAt].filter((x): x is string => Boolean(x)).sort().at(-1)!,
        }));
      },
    };
  };

  /** Like the storage policy: suppliers read their own files; customers and staff read any approved supplier's. */
  const termsFile = async (termsId: string): Promise<TermsFile | null> => {
    const t = store().terms.find((x) => x.id === termsId);
    if (!t?.bytes) return null;
    const approved = store().suppliers.find((s) => s.id === t.supplierId)?.approved;
    const allowed = t.supplierId === mySupplierId || session.isStaff || (isCustomer && approved);
    return allowed ? { name: t.fileName || "terms.pdf", bytes: t.bytes } : null;
  };

  return { customer, supplier, staff, termsFile };
}

/** Demo mode: which business owns a request (for notifications only). */
export const demoRequestOrg = (requestId: string) => store().requests.find((r) => r.id === requestId)?.orgId;
/** For the health audit: a finding is done once the job raised for it is signed off. */
export const demoRequestStatus = (requestId: string) => store().requests.find((r) => r.id === requestId)?.status ?? null;
/** For the startup toolkit: a request's title, to show on the stage it was raised from. */
export const demoRequestTitle = (requestId: string) => store().requests.find((r) => r.id === requestId)?.title ?? null;
/** A business's jobs, for the referral totals (customer prices only; P7-3). */
export const demoOrgJobs = (orgId: string) =>
  store().requests.filter((r) => r.orgId === orgId).map((r) => ({ status: r.status, price: r.awardedPrice, awardedAt: r.awardedAt }));
