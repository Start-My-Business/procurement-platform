// Procurement rules, from docs/reference/procurement.html and the procurement band of
// platform-workflows.html. Pure functions with no database or UI code (see domain.test.ts).
//
// Prices: a customer only ever sees customer prices (supplier price + SMB markup). Types that
// a customer page receives have no supplier price in them at all.

export const SERVICE_GROUPS = [
  { name: "Finance", items: ["Bookkeeping & accounting", "Business banking setup", "Business plans", "Pitch deck", "SEIS & EIS", "Startup funding"] },
  { name: "Legal", items: ["Company formation", "Trade mark", "Legal assistance & contracts"] },
  { name: "Marketing", items: ["Website design & creation", "Logo design", "Content writing", "Social media marketing", "SEO"] },
  { name: "Operational", items: ["Office presence", "MVP development", "Software development", "Mobile app development", "Small business software tools", "Startup mentoring"] },
  { name: "Other services", note: "Not on the marketplace yet", items: ["Insurance", "HR & payroll", "IT & cyber", "Property & facilities", "Something else"] },
] as const;

export const CATEGORIES: string[] = SERVICE_GROUPS.flatMap((g) => [...g.items]);
export const groupOf = (c: string) => SERVICE_GROUPS.find((g) => (g.items as readonly string[]).includes(c))?.name ?? "Other services";
export const categoryLabel = (c: string) => `${groupOf(c)} · ${c}`;

/** Services where the supplier must be a regulated professional, and which need a letter of engagement. */
export const REGULATED: Record<string, string> = {
  "Legal assistance & contracts": "Solicitors (SRA regulated)",
  "Trade mark": "Trade mark attorneys",
  "Bookkeeping & accounting": "Accountants (ICAEW/ACCA regulated)",
  "SEIS & EIS": "Investment advisers (FCA regulated)",
  "Startup funding": "Finance advisers (FCA regulated)",
  "Company formation": "Company formation agents",
};
/** Must match public.el_required() in the database. */
export const needsEngagementLetter = (category: string) => category in REGULATED;

export type Criterion = "time" | "cost" | "quality" | "satisfaction";
export type Weights = Record<Criterion, number>;
export const CRITERIA: [Criterion, string][] = [
  ["time", "Time"],
  ["cost", "Cost"],
  ["quality", "Quality"],
  ["satisfaction", "Satisfaction"],
];
export const DEFAULT_WEIGHTS: Weights = { time: 25, cost: 35, quality: 25, satisfaction: 15 };

export type Scope = {
  summary: string;
  deliverables: string[];
  acceptance: string[];
  assumptions: string[];
  questions: string[];
};

export type RequestStatus = "quotes" | "underway" | "completed" | "cancelled";
export type Party = "customer" | "supplier";

export type Supplier = {
  id: string;
  name: string;
  categories: string[];
  /** Average quality rating at sign-off, 0–5. */
  quality: number | null;
  onTimePct: number | null;
  /** Satisfaction: mean of the three sign-off ratings, 0–5. */
  csat: number | null;
  jobs: number;
  typicalDays: number | null;
  priceBand: string | null;
  location: string | null;
  notes: string | null;
  regulatedBy: string | null;
  approved: boolean;
  /** Assigned by SMB staff when approving (Phase 2). */
  tier: "critical" | "high" | "standard" | null;
  suspendedAt: string | null;
  /**
   * The services this supplier can be sent new work for today: approved, not suspended, and
   * every required compliance document verified and in date (src/lib/compliance/domain.ts).
   */
  matchable: string[];
  /** KPIs from the Supplier Code (section 10), as percentages. Null until measured. */
  kpiTime: number | null;
  kpiQuality: number | null;
  kpiCost: number | null;
};

/** A quote as the customer sees it: `price` is the customer price. */
export type Quote = {
  supplierId: string;
  price: number;
  startDate: string; // YYYY-MM-DD
  finishDate: string;
  notes: string | null;
  submittedAt: string | null;
  onTime: boolean;
  termsId: string | null;
  elId: string | null;
};

export type Invite = { supplierId: string; status: string; fit: number | null; reason: string | null; respondedAt?: string | null };

export type MilestoneStatus = "open" | "submitted" | "accepted" | "returned";
export type Milestone = {
  id: string;
  position: number;
  label: string;
  status: MilestoneStatus;
  note: string | null;
  submittedAt: string | null;
  acceptedAt: string | null;
};

export type ReturnCategory = "supplier_error" | "client_change";
export type ReturnEvent = { id: string; milestoneId: string | null; milestoneLabel: string; category: ReturnCategory; reason: string; createdAt: string };

export type ChangeStatus = "pending" | "approved" | "rejected";
/** `newPrice` is in the viewer's own prices: customer prices for customers, supplier prices for suppliers. */
export type ChangeRequest = {
  id: string;
  raisedBy: Party;
  description: string;
  newPrice: number | null;
  newFinish: string | null;
  status: ChangeStatus;
  raisedAt: string;
  respondedAt: string | null;
};

/** Time, Cost and Quality rated 1–5 at sign-off; satisfaction is their mean; on time is measured. */
export type Rating = { time: number; cost: number; quality: number; satisfaction: number; onTime: boolean; comment?: string | null };

export type TermsAcceptance = { termsId: string | null; elId: string | null; acceptedAt: string; wording?: string };

/** The standard package a request came from, in customer prices. */
export type PackageBase = { name: string; summary: string; price: number; deliverables: string[]; acceptance: string[]; sample?: boolean };

export type ProcurementRequest = {
  id: string;
  title: string;
  category: string;
  need: string;
  budget: number | null;
  neededBy: string | null;
  scope: Scope;
  weights: Weights;
  status: RequestStatus;
  scopeType: "custom" | "standard";
  packageId: string | null;
  base: PackageBase | null;
  quoteDeadline: string | null;
  message: string | null;
  awardedTo: string | null;
  /** Current agreed customer price; moves only with agreed changes. */
  awardedPrice: number | null;
  baselinePrice: number | null;
  startDate: string | null;
  finishDate: string | null;
  baselineFinishDate: string | null;
  awardedAt: string | null;
  completedAt: string | null;
  rating: Rating | null;
  createdAt: string;
  invites: Invite[];
  quotes: Quote[];
  milestones: Milestone[];
  returns: ReturnEvent[];
  changes: ChangeRequest[];
  termsAcceptance: TermsAcceptance | null;
};

export type TermsKind = "terms" | "engagement_letter";
export type Terms = {
  id: string;
  supplierId: string;
  kind: TermsKind;
  version: string;
  body: string | null;
  fileName: string | null;
  /** True when the terms are a PDF; read it through /files/terms/[id]. */
  hasFile: boolean;
  createdAt: string;
};

/** A standard package as the customer sees it. */
export type PackageOffer = {
  id: string;
  category: string;
  name: string;
  summary: string;
  deliverables: string[];
  acceptance: string[];
  turnaroundDays: number;
  price: number;
  sample: boolean;
  supplierId: string;
  supplierName: string;
};

/** A standard package as its supplier (or staff) sees it. */
export type SupplierPackage = Omit<PackageOffer, "price" | "sample" | "supplierName"> & {
  supplierPrice: number;
  priceConfirmed: boolean;
  active: boolean;
};

// ---------- dates & money ----------
export const today = () => new Date().toISOString().slice(0, 10);
export const addDays = (iso: string, d: number) => new Date(Date.parse(iso.slice(0, 10)) + d * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 864e5);
/** £ with thousands separators; pence only when there are some. */
export const gbp = (n: number | null | undefined) => {
  if (n == null || Number.isNaN(n)) return "—";
  const whole = Math.abs(n - Math.round(n)) < 0.005;
  // A minus goes before the pound sign: -£2,000, not £-2,000.
  return (n < 0 ? "-£" : "£") + Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const formatDate = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const d = String(iso).slice(0, 10);
  return `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// ---------- markup (mirrors the database functions; docs/DECISIONS.md P1-1) ----------
/** The platform markup when no rule is more specific (docs/DECISIONS.md B1: 30%, decided 11 Dec 2026). Staff change it in the console. */
export const DEFAULT_MARKUP_PCT = 30;

export type MarkupRule = { id: string; supplierId: string | null; category: string | null; percent: number; isPlaceholder: boolean; note: string | null };

/** Supplier rule, then category rule, then the platform fallback. */
export function markupFor(rules: MarkupRule[], supplierId: string, category: string): number {
  return (
    rules.find((r) => r.supplierId === supplierId)?.percent ??
    rules.find((r) => !r.supplierId && r.category === category)?.percent ??
    rules.find((r) => !r.supplierId && !r.category)?.percent ??
    DEFAULT_MARKUP_PCT
  );
}
/** Customer price: supplier price plus markup, to the nearest pound. */
export const withMarkup = (supplierPrice: number, pct: number) => Math.round(supplierPrice * (1 + pct / 100));
/** Supplier price behind a customer price, to the penny. */
export const withoutMarkup = (customerPrice: number, pct: number) => Math.round((customerPrice / (1 + pct / 100)) * 100) / 100;

// ---------- weights ----------
/** Clamp each weight to 0–100 and fill gaps from the defaults. */
export function cleanWeights(w: Partial<Record<Criterion, unknown>> | null | undefined): Weights {
  const out = { ...DEFAULT_WEIGHTS };
  for (const [k] of CRITERIA) {
    const v = Math.round(Number(w?.[k]));
    if (Number.isFinite(v) && v >= 0 && v <= 100) out[k] = v;
  }
  return out;
}

/** Scale weights to percentages that add up to 100. */
export function normaliseWeights(w: Weights): Weights {
  const total = w.time + w.cost + w.quality + w.satisfaction || 1;
  return {
    time: (w.time * 100) / total,
    cost: (w.cost * 100) / total,
    quality: (w.quality * 100) / total,
    satisfaction: (w.satisfaction * 100) / total,
  };
}

// ---------- track record ----------
/** Quality score out of 100: the zero-rework rate once measured, else the rating, else 70. */
export const qualityScore = (s: Pick<Supplier, "kpiQuality" | "quality"> | undefined) =>
  s?.kpiQuality ?? (s?.quality != null ? Math.round((s.quality / 5) * 100) : 70);
/** Satisfaction score out of 100 (3.5 / 5 when unknown, as in procurement.html). */
export const satisfactionScore = (s: Pick<Supplier, "csat"> | undefined) => Math.round(((s?.csat ?? 3.5) / 5) * 100);

// ---------- scoring ----------
export type ScoredQuote = Quote & { supplierName: string; scores: Weights; total: number };

/**
 * Score every quote 0–100 on each criterion, then combine using the request's weights.
 * Uses customer prices only.
 * - cost: cheapest quote scores 100, others relative to it
 * - time: with a needed-by date, lose 10 points per day late; otherwise shortest job scores 100
 * - quality / satisfaction: the supplier's track record on SMB
 */
export function scoreQuotes(r: Pick<ProcurementRequest, "quotes" | "weights" | "neededBy">, suppliers: Supplier[]): ScoredQuote[] {
  const qs = r.quotes.filter((q) => q.price > 0);
  if (!qs.length) return [];
  const w = normaliseWeights(r.weights);
  const minPrice = Math.min(...qs.map((q) => q.price));
  const duration = (q: Quote) => Math.max(1, daysBetween(q.startDate, q.finishDate));
  const minDuration = Math.min(...qs.map(duration));

  return qs
    .map((q) => {
      const s = suppliers.find((x) => x.id === q.supplierId);
      const cost = Math.round((minPrice / q.price) * 100);
      const time = r.neededBy
        ? Math.max(0, 100 - Math.max(0, daysBetween(r.neededBy, q.finishDate)) * 10)
        : Math.round((minDuration / duration(q)) * 100);
      const quality = qualityScore(s);
      const satisfaction = satisfactionScore(s);
      const total = Math.round((time * w.time + cost * w.cost + quality * w.quality + satisfaction * w.satisfaction) / 100);
      return { ...q, supplierName: s?.name ?? "Unknown supplier", scores: { time, cost, quality, satisfaction }, total };
    })
    .sort((a, b) => b.total - a.total);
}

// ---------- standard scope vs custom scope ----------
const norm = (a: string[]) => a.map((x) => x.trim().toLowerCase());
export type ScopeDiff = { added: string[]; removed: string[]; acceptanceChanged: boolean };

/** What changed from the standard package (procurement.html diffList). */
export function scopeDiff(base: Pick<PackageBase, "deliverables" | "acceptance">, scope: Pick<Scope, "deliverables" | "acceptance">): ScopeDiff {
  const b = norm(base.deliverables);
  const n = norm(scope.deliverables);
  return {
    added: scope.deliverables.filter((_, i) => !b.includes(n[i])),
    removed: base.deliverables.filter((_, i) => !n.includes(b[i])),
    acceptanceChanged: JSON.stringify(norm(base.acceptance)) !== JSON.stringify(norm(scope.acceptance)),
  };
}
export const isUnchanged = (d: ScopeDiff) => !d.added.length && !d.removed.length && !d.acceptanceChanged;

// ---------- status ----------
export type Tone = "neutral" | "good" | "warn" | "bad";

export function stage(r: Pick<ProcurementRequest, "status" | "quotes" | "scopeType">): { label: string; tone: Tone; index: number } {
  if (r.status === "cancelled") return { label: "Cancelled", tone: "neutral", index: -1 };
  const std = r.scopeType === "standard";
  if (r.status === "completed") return { label: "Completed", tone: "good", index: std ? 2 : 3 };
  if (r.status === "underway") return { label: "Underway", tone: "good", index: std ? 1 : 2 };
  const n = r.quotes.length;
  if (n > 0) return { label: `${n} quote${n > 1 ? "s" : ""} in`, tone: "warn", index: 1 };
  return { label: "Awaiting quotes", tone: "neutral", index: 0 };
}

/** The steps in the request page tracker: three for a standard order, four for quotes. */
export const trackerSteps = (scopeType: ProcurementRequest["scopeType"]) =>
  scopeType === "standard" ? ["Ordered", "Underway", "Completed"] : ["Quotes requested", "Comparing", "Underway", "Completed"];

export function timeStatus(r: Pick<ProcurementRequest, "status" | "rating" | "finishDate" | "neededBy" | "quoteDeadline" | "quotes">, now = today()): { label: string; tone: Tone } {
  if (r.status === "completed") return r.rating?.onTime === false ? { label: "Late", tone: "bad" } : { label: "On time", tone: "good" };
  if (r.status === "underway") {
    if (r.finishDate && now > r.finishDate) return { label: "Overdue", tone: "bad" };
    if (r.neededBy && r.finishDate && r.finishDate > r.neededBy)
      return { label: `Late ${daysBetween(r.neededBy, r.finishDate)}d`, tone: "warn" };
    return { label: "On track", tone: "good" };
  }
  if (r.status === "quotes" && r.quoteDeadline && now > r.quoteDeadline && !r.quotes.length) return { label: "No quotes yet", tone: "warn" };
  return { label: "—", tone: "neutral" };
}

// ---------- milestones ----------
export const MILESTONE_LABEL: Record<MilestoneStatus, { label: string; tone: Tone }> = {
  open: { label: "In progress", tone: "neutral" },
  submitted: { label: "Ready for review", tone: "warn" },
  accepted: { label: "Accepted", tone: "good" },
  returned: { label: "Returned", tone: "bad" },
};
/** The supplier can mark a milestone complete when it's with them. */
export const canSubmitMilestone = (m: Milestone) => m.status === "open" || m.status === "returned";
/** The customer can return a milestone the supplier has marked complete, even after accepting it. */
export const canReturnMilestone = (m: Milestone) => m.status === "submitted" || m.status === "accepted";
export const allAccepted = (ms: Milestone[]) => ms.every((m) => m.status === "accepted");
export const reworkCount = (returns: ReturnEvent[], milestoneId?: string) =>
  returns.filter((e) => e.category === "supplier_error" && (milestoneId == null || e.milestoneId === milestoneId)).length;
export const clientChangeCount = (returns: ReturnEvent[], milestoneId: string) =>
  returns.filter((e) => e.category === "client_change" && e.milestoneId === milestoneId).length;

// ---------- change control ----------
export const pendingChanges = (changes: ChangeRequest[], raisedBy: Party) => changes.filter((c) => c.status === "pending" && c.raisedBy === raisedBy);
export const CHANGE_STATUS_LABEL: Record<ChangeStatus, { label: string; tone: Tone }> = {
  pending: { label: "Pending", tone: "warn" },
  approved: { label: "Agreed", tone: "good" },
  rejected: { label: "Rejected", tone: "bad" },
};

/** Convert a price proposed by one side into the other side's prices (P1-10). */
export function convertChangePrice(price: number, from: Party, markupPct: number) {
  return from === "customer"
    ? { customerPrice: Math.round(price * 100) / 100, supplierPrice: withoutMarkup(price, markupPct) }
    : { customerPrice: withMarkup(price, markupPct), supplierPrice: Math.round(price * 100) / 100 };
}

// ---------- sign-off ----------
/** Satisfaction is the mean of the three ratings; on time is measured against the agreed finish date. */
export function signOffRating(scores: { time: number; cost: number; quality: number }, finishDate: string | null, now = today(), comment?: string | null): Rating {
  return {
    ...scores,
    satisfaction: Math.round(((scores.time + scores.cost + scores.quality) / 3) * 10) / 10,
    onTime: !finishDate || now <= finishDate,
    comment: comment?.trim() || null,
  };
}

// ---------- terms acceptance (wording must match public.record_acceptance) ----------
export const termsWording = (version: string) => `I confirm I have read and accept the supplier's terms of business (v${version})`;
export const engagementWording = (version: string) => `I acknowledge receipt of this letter of engagement (v${version}) and agree to its terms`;

/** Without Claude: a plain side-by-side of what came with each quote. */
export type TermsSummary = { supplierId: string; supplierName: string; terms: Terms | null; el: Terms | null; elMissing: boolean };
export function termsSideBySide(
  quotes: Pick<Quote, "supplierId" | "termsId" | "elId">[],
  terms: Terms[],
  suppliers: Pick<Supplier, "id" | "name">[],
  category: string
): TermsSummary[] {
  const byId = (id: string | null) => (id ? (terms.find((t) => t.id === id) ?? null) : null);
  return quotes.map((q) => ({
    supplierId: q.supplierId,
    supplierName: suppliers.find((s) => s.id === q.supplierId)?.name ?? "Unknown supplier",
    terms: byId(q.termsId),
    el: byId(q.elId),
    elMissing: needsEngagementLetter(category) && !q.elId,
  }));
}

// ---------- dashboard ----------
export type Metrics = {
  live: number;
  onTime: number;
  awarded: number;
  budgetDelta: number;
  budgetTotal: number;
  quality: number | null;
  satisfaction: number | null;
  rated: number;
};

export function metrics(requests: ProcurementRequest[], now = today()): Metrics {
  const live = requests.filter((r) => r.status === "underway" || r.status === "completed");
  const withBudget = live.filter((r) => (r.budget ?? 0) > 0 && (r.awardedPrice ?? 0) > 0);
  const rated = requests.filter((r) => r.status === "completed" && r.rating);
  const avg = (k: "quality" | "satisfaction") => (rated.length ? rated.reduce((a, r) => a + (r.rating?.[k] ?? 0), 0) / rated.length : null);
  return {
    live: live.length,
    onTime: live.filter((r) => timeStatus(r, now).tone === "good").length,
    awarded: live.reduce((a, r) => a + (r.awardedPrice ?? 0), 0),
    budgetDelta: withBudget.reduce((a, r) => a + (r.budget! - r.awardedPrice!), 0),
    budgetTotal: withBudget.reduce((a, r) => a + r.budget!, 0),
    quality: avg("quality"),
    satisfaction: avg("satisfaction"),
    rated: rated.length,
  };
}

export type Todo = { requestId: string; title: string; text: string; action: string; tone: Tone };

/** The customer's to-do list on the procurement dashboard. */
export function todos(requests: ProcurementRequest[], now = today()): Todo[] {
  const out: Todo[] = [];
  const add = (r: ProcurementRequest, text: string, action: string, tone: Tone = "warn") => out.push({ requestId: r.id, title: r.title, text, action, tone });
  for (const r of requests) {
    if (r.status === "quotes" && r.quotes.length > 0) add(r, `Compare ${plural(r.quotes.length, "quote")}`, "Compare");
    else if (r.status === "quotes" && r.quoteDeadline && now > r.quoteDeadline) add(r, "Quote deadline passed with no quotes", "Check");
    if (r.status !== "underway") continue;
    const supChanges = pendingChanges(r.changes, "supplier").length;
    if (supChanges) add(r, "Change request from the supplier: your decision needed", "Decide", "bad");
    const toReview = r.milestones.filter((m) => m.status === "submitted").length;
    if (toReview) add(r, `${plural(toReview, "milestone")} ready for review`, "Review");
    if (r.milestones.length && allAccepted(r.milestones)) add(r, "All milestones accepted: sign off and rate", "Sign off", "good");
    if (r.finishDate && now > r.finishDate) add(r, "Past the agreed finish date", "Check", "bad");
  }
  return out;
}

// ---------- supplier matching (used when Claude isn't available) ----------
/** Whether a supplier can be invited, quote or be awarded new work for this service today. */
export const canTakeWork = (s: Pick<Supplier, "approved" | "matchable">, category: string) => s.approved && s.matchable.includes(category);

export type Match = { supplierId: string; fit: number; reason: string };

export function rankSuppliers(category: string, suppliers: Supplier[]): Match[] {
  return suppliers
    .filter((s) => canTakeWork(s, category))
    .map((s) => ({
      supplierId: s.id,
      fit: Math.round((qualityScore(s) / 100) * 40 + ((s.kpiTime ?? s.onTimePct ?? 80) / 100) * 30 + (satisfactionScore(s) / 100) * 30),
      reason: `Covers ${category}; ranked on quality, on-time record and customer ratings.`,
    }))
    .sort((a, b) => b.fit - a.fit)
    .slice(0, 5);
}

export function templateScope(category: string, need: string): { title: string } & Scope & { weights: Weights } {
  const desc = need.trim();
  return {
    title: `${category || "Service"} request`,
    summary: desc,
    deliverables: [
      "Initial call to confirm requirements and timescales",
      `Delivery of the agreed work: ${desc.slice(0, 120)}`,
      "Written summary of what was done and recommended next steps",
    ],
    acceptance: ["Work delivered by the needed-by date", "Fixed price agreed before work starts"],
    assumptions: ["Supplier prices the full scope as a fixed fee"],
    questions: [],
    weights: { ...DEFAULT_WEIGHTS },
  };
}

export const rfqMessage = (title: string) =>
  `Hello,\n\nWe’d like a fixed-price quote for "${title}". The full scope is attached. Please include your price, start date, finish date and who will do the work.\n\nThanks`;
