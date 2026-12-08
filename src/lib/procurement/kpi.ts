// Supplier KPIs, from the Supplier Code of Conduct, section 10 (docs/reference/supplier-code.html).
// Mirrors public.refresh_supplier_kpis() in the database, so demo mode gives the same numbers.
import type { Rating } from "./domain";

/** Minimum thresholds (Supplier Code 10.7). Alerts and reviews come with the Phase 2 dashboard. */
export const KPI_TARGETS = { time: 90, cost: 95, quality: 80, satisfaction: 4 } as const;

export type KpiJob = { completedAt: string; rating: Rating; supplierErrors: number };
export type KpiInvite = { createdAt: string; quoteDeadline: string | null; respondedAt: string | null; quoteOnTime: boolean | null };

export type Kpis = {
  jobs: number;
  /** % of jobs finished on or before the agreed (adjusted) finish date. */
  onTimePct: number;
  /** Average quality rating, 1–5. */
  quality: number;
  /** Average satisfaction (mean of the three ratings), 1–5. */
  csat: number;
  /** (quote timeliness + on-time delivery) / 2, as a %. */
  kpiTime: number;
  /** % of jobs with no supplier-error returns. */
  kpiQuality: number;
};

const YEAR = 365 * 864e5;
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Rolling 12 months. Returns null when the supplier has no completed jobs in that time. */
export function computeKpis(jobs: KpiJob[], invites: KpiInvite[], now = new Date()): Kpis | null {
  const since = now.getTime() - YEAR;
  const recent = jobs.filter((j) => Date.parse(j.completedAt) > since);
  if (!recent.length) return null;
  const n = recent.length;
  const delivery = (recent.filter((j) => j.rating.onTime).length * 100) / n;

  const todayIso = now.toISOString().slice(0, 10);
  const due = invites.filter((i) => Date.parse(i.createdAt) > since && (i.respondedAt || (i.quoteDeadline != null && i.quoteDeadline < todayIso)));
  const timely = due.filter(
    (i) => i.respondedAt && (!i.quoteDeadline || i.respondedAt.slice(0, 10) <= i.quoteDeadline) && i.quoteOnTime !== false
  ).length;
  const kpiTime = due.length ? ((timely * 100) / due.length + delivery) / 2 : delivery;

  return {
    jobs: n,
    onTimePct: Math.round(delivery),
    quality: round1(recent.reduce((a, j) => a + j.rating.quality, 0) / n),
    csat: round1(recent.reduce((a, j) => a + j.rating.satisfaction, 0) / n),
    kpiTime: Math.round(kpiTime),
    kpiQuality: Math.round((recent.filter((j) => j.supplierErrors === 0).length * 100) / n),
  };
}

/** For display: is a KPI at or above its target? */
export const onTarget = (value: number | null, target: number) => (value == null ? null : value >= target);
