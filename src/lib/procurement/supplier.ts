// What a supplier sees in their portal: RFQs sent to them and their jobs, in supplier prices.
// Pure types and rules (see supplier.test.ts). Shapes match public.supplier_work().
import {
  addDays,
  daysBetween,
  formatDate,
  pendingChanges,
  today,
  type ChangeRequest,
  type Milestone,
  type PackageBase,
  type Rating,
  type ReturnEvent,
  type Scope,
  type Supplier,
  type TermsAcceptance,
  type Tone,
} from "./domain";

export type SupplierQuote = {
  supplierPrice: number;
  customerPrice: number;
  markupPct: number;
  startDate: string;
  finishDate: string;
  notes: string | null;
  submittedAt: string;
  onTime: boolean;
  termsId: string | null;
  elId: string | null;
};

export type SupplierJob = {
  customerName: string;
  /** Current agreed supplier price (moves with agreed changes). */
  supplierPrice: number;
  baselineSupplierPrice: number;
  markupPct: number;
  customerPrice: number;
  startDate: string;
  finishDate: string;
  baselineFinishDate: string;
  awardedAt: string;
  completedAt: string | null;
  rating: Rating | null;
  milestones: Milestone[];
  returns: ReturnEvent[];
  /** newPrice in supplier prices. */
  changes: ChangeRequest[];
  termsAcceptance: TermsAcceptance | null;
};

export type SupplierWork = {
  id: string;
  title: string;
  category: string;
  scope: Scope;
  scopeType: "custom" | "standard";
  base: PackageBase | null;
  neededBy: string | null;
  quoteDeadline: string | null;
  message: string | null;
  createdAt: string;
  /** not_selected: the customer awarded someone else. */
  status: "quotes" | "underway" | "completed" | "cancelled" | "not_selected";
  invite: { status: string; respondedAt: string | null } | null;
  quote: SupplierQuote | null;
  job: SupplierJob | null;
};

/** Open RFQs the supplier still has to answer. */
export const quotesNeeded = (work: SupplierWork[]) => work.filter((w) => w.status === "quotes" && !w.quote && w.invite?.status !== "Declined");
export const openRfqs = (work: SupplierWork[]) => work.filter((w) => w.status === "quotes");
export const activeJobs = (work: SupplierWork[]) => work.filter((w) => w.job && w.status === "underway");
export const completedJobs = (work: SupplierWork[]) => work.filter((w) => w.job && w.status === "completed");

export function rfqBadge(w: SupplierWork): { label: string; tone: Tone } {
  if (w.job) return w.status === "completed" ? { label: "Completed", tone: "good" } : { label: w.scopeType === "standard" ? "Pre-agreed order" : "You won this", tone: "good" };
  if (w.status === "not_selected") return { label: "Not selected", tone: "neutral" };
  if (w.status !== "quotes") return { label: "Closed", tone: "neutral" };
  if (w.invite?.status === "Declined") return { label: "Declined", tone: "bad" };
  if (w.quote) return { label: "Quote sent", tone: "good" };
  return { label: "Response needed", tone: "warn" };
}

export type Alert = { tone: "warn" | "bad"; text: string; href: string };

/** The "needs your attention" list on the supplier overview (procurement.html vPortalDash). */
export function supplierAlerts(work: SupplierWork[], me: Pick<Supplier, "approved">, hasTerms: boolean, now = today()): Alert[] {
  const out: Alert[] = [];
  const need = quotesNeeded(work);
  if (need.length) {
    const days = need.map((w) => (w.quoteDeadline ? daysBetween(now, w.quoteDeadline) : 99));
    const nearest = Math.min(...days);
    out.push({
      tone: nearest < 2 ? "bad" : "warn",
      text: `${need.length} quote request${need.length > 1 ? "s" : ""} waiting for your response${nearest < 99 ? ` (${Math.max(0, nearest)} day${nearest === 1 ? "" : "s"} to the nearest deadline)` : ""}`,
      href: "/supplier/quotes",
    });
  }
  for (const w of activeJobs(work)) {
    const j = w.job!;
    if (now > j.finishDate) out.push({ tone: "bad", text: `Overdue: “${w.title}”. The finish date was ${formatDate(j.finishDate)}.`, href: `/supplier/jobs/${w.id}` });
    if (pendingChanges(j.changes, "customer").length) out.push({ tone: "warn", text: `Client change request on “${w.title}”: your decision needed`, href: `/supplier/jobs/${w.id}` });
    const returned = j.milestones.filter((m) => m.status === "returned").length;
    if (returned) out.push({ tone: "warn", text: `${returned} milestone${returned > 1 ? "s" : ""} returned on “${w.title}”`, href: `/supplier/jobs/${w.id}` });
  }
  if (me.approved && !hasTerms) out.push({ tone: "warn", text: "Terms of business not yet added. Customers see a warning on your quotes.", href: "/supplier/terms" });
  return out;
}

/** Default dates for a new quote: start in 3 days (procurement.html). */
export const defaultQuoteStart = (now = today()) => addDays(now, 3);
