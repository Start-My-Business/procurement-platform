// Procurement rules, ported from the original Procurement board.
// Pure functions with no database or UI code, so they're easy to test (see domain.test.ts).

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

/** Services where the supplier must be a regulated professional. */
export const REGULATED: Record<string, string> = {
  "Legal assistance & contracts": "Solicitors (SRA regulated)",
  "Trade mark": "Trade mark attorneys",
  "Bookkeeping & accounting": "Accountants (ICAEW/ACCA regulated)",
  "SEIS & EIS": "Investment advisers (FCA regulated)",
  "Startup funding": "Finance advisers (FCA regulated)",
  "Company formation": "Company formation agents",
};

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

export type Supplier = {
  id: string;
  name: string;
  categories: string[];
  quality: number | null;
  onTimePct: number | null;
  csat: number | null;
  jobs: number;
  typicalDays: number | null;
  priceBand: string | null;
  location: string | null;
  notes: string | null;
  regulatedBy: string | null;
  approved: boolean;
};

export type Quote = {
  supplierId: string;
  price: number;
  startDate: string; // YYYY-MM-DD
  finishDate: string;
  notes: string | null;
};

export type Invite = { supplierId: string; status: string; fit: number | null; reason: string | null };
export type Milestone = { id: string; position: number; label: string; done: boolean };
export type Rating = { quality: number; satisfaction: number; onTime: boolean; comment?: string };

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
  quoteDeadline: string | null;
  message: string | null;
  awardedTo: string | null;
  awardedPrice: number | null;
  startDate: string | null;
  finishDate: string | null;
  awardedAt: string | null;
  completedAt: string | null;
  rating: Rating | null;
  createdAt: string;
  invites: Invite[];
  quotes: Quote[];
  milestones: Milestone[];
};

// ---------- dates & money ----------
export const today = () => new Date().toISOString().slice(0, 10);
export const addDays = (iso: string, d: number) => new Date(Date.parse(iso) + d * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
export const gbp = (n: number | null | undefined) =>
  n == null || Number.isNaN(n) ? "—" : "£" + Math.round(n).toLocaleString("en-GB");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const formatDate = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const d = String(iso).slice(0, 10);
  return `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
};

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

// ---------- scoring ----------
export type ScoredQuote = Quote & { supplierName: string; scores: Weights; total: number };

/**
 * Score every quote 0–100 on each criterion, then combine using the request's weights.
 * - cost: cheapest quote scores 100, others relative to it
 * - time: with a needed-by date, lose 10 points per day late; otherwise shortest job scores 100
 * - quality / satisfaction: the supplier's track record out of 5 (3.5 if unknown)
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
      const quality = Math.round(((s?.quality ?? 3.5) / 5) * 100);
      const satisfaction = Math.round(((s?.csat ?? 3.5) / 5) * 100);
      const total = Math.round((time * w.time + cost * w.cost + quality * w.quality + satisfaction * w.satisfaction) / 100);
      return { ...q, supplierName: s?.name ?? "Unknown supplier", scores: { time, cost, quality, satisfaction }, total };
    })
    .sort((a, b) => b.total - a.total);
}

// ---------- status ----------
export type Tone = "neutral" | "good" | "warn" | "bad";

export function stage(r: ProcurementRequest): { label: string; tone: Tone; index: number } {
  if (r.status === "cancelled") return { label: "Cancelled", tone: "neutral", index: -1 };
  if (r.status === "completed") return { label: "Completed", tone: "good", index: 3 };
  if (r.status === "underway") return { label: "Underway", tone: "good", index: 2 };
  const n = r.quotes.length;
  if (n > 0) return { label: `${n} quote${n > 1 ? "s" : ""} in`, tone: "warn", index: 1 };
  return { label: "Awaiting quotes", tone: "neutral", index: 0 };
}

export function timeStatus(r: ProcurementRequest, now = today()): { label: string; tone: Tone } {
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

export type Todo = { requestId: string; title: string; text: string; action: string };

export function todos(requests: ProcurementRequest[], now = today()): Todo[] {
  const out: Todo[] = [];
  for (const r of requests) {
    if (r.status === "quotes" && r.quotes.length > 0) out.push({ requestId: r.id, title: r.title, text: "Quotes are in: compare and award", action: "Compare" });
    else if (r.status === "quotes" && r.quoteDeadline && now > r.quoteDeadline)
      out.push({ requestId: r.id, title: r.title, text: "Quote deadline passed with no quotes", action: "Check" });
    if (r.status === "underway" && r.finishDate && now > r.finishDate) out.push({ requestId: r.id, title: r.title, text: "Past the agreed finish date", action: "Check" });
    if (r.status === "completed" && !r.rating) out.push({ requestId: r.id, title: r.title, text: "Rate the finished work", action: "Rate" });
  }
  return out;
}

// ---------- supplier matching (used when Claude isn't available) ----------
export type Match = { supplierId: string; fit: number; reason: string };

export function rankSuppliers(category: string, suppliers: Supplier[]): Match[] {
  return suppliers
    .filter((s) => s.approved && s.categories.includes(category))
    .map((s) => ({
      supplierId: s.id,
      fit: Math.round(((s.quality ?? 3.5) / 5) * 40 + ((s.onTimePct ?? 80) / 100) * 30 + ((s.csat ?? 3.5) / 5) * 30),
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
