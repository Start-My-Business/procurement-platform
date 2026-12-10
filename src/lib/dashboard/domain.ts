// The customer dashboard (docs/reference/customer-dashboard.html): overview → section → record.
// Every figure is worked out here from records the customer can already see (their own requests in
// customer prices, their latest health audit, the contracts they've added) and carries the ids of
// the records behind it, so a click opens exactly those (BUILD_SPEC section 4). Pure functions:
// the same figures in demo mode and with Supabase. docs/DECISIONS.md P5-1 onwards.
import { PILLARS, rankFindings, quickWins, type Finding, type PillarId, type Scores } from "@/lib/audit/domain";
import {
  addDays,
  allAccepted,
  categoryLabel,
  daysBetween,
  formatDate,
  gbp,
  todos,
  type ProcurementRequest,
  type Supplier,
  type Todo,
} from "@/lib/procurement/domain";

export const SECTIONS = ["cost", "time", "quality", "satisfaction", "pipeline", "risk"] as const;
export type SectionId = (typeof SECTIONS)[number];
export const isSection = (s: unknown): s is SectionId => typeof s === "string" && (SECTIONS as readonly string[]).includes(s);

/** Wording from the prototype. */
export const SECTION_META: Record<SectionId, { title: string; desc: string; barsTitle: string }> = {
  cost: { title: "Cost", desc: "Where your money is committed, what you’ve spent, and where your health audit found savings.", barsTitle: "Committed spend by category" },
  time: { title: "Time", desc: "Whether work is finishing when planned, and what is next on your critical path.", barsTitle: "Actual days vs planned (live and finished work)" },
  quality: { title: "Quality", desc: "How suppliers are performing on quality and rework, and whether they’re on the approved panel.", barsTitle: "Quality score by supplier" },
  satisfaction: { title: "Satisfaction", desc: "Your own ratings of finished work. These feed supplier rankings for future matches.", barsTitle: "Your ratings by area" },
  pipeline: { title: "Procurement pipeline", desc: "Every service from recommendation through quotes, delivery and completion.", barsTitle: "Procurements by stage" },
  risk: { title: "Risk & compliance", desc: "Gaps found by your health audit across contracts, compliance and exit readiness.", barsTitle: "Health audit pillars (out of 100)" },
};

export type Tone = "neutral" | "good" | "warn" | "bad";
export type FigureKind = "health" | "tile" | "flag" | "kpi" | "bar";
/** A record behind a figure: "request:<id>", "finding:<id>", "evidence:<id>" or "audit:<id>". */
export type SourceRef = string;
export type Figure = {
  section: SectionId | "overview";
  key: string;
  kind: FigureKind;
  position: number;
  label: string;
  /** The number itself, when there is one (null: not enough data yet). */
  value: number | null;
  /** What the dashboard shows, e.g. "£4,800" or "4.6 / 5". */
  display: string;
  note: string | null;
  tone: Tone | null;
  sources: SourceRef[];
};
export type Snapshot = { asOf: string; hash: string; figures: Figure[] };

export type ContractInput = { id: string; title: string; counterparty: string | null; renewalDate: string | null; autoRenews: boolean | null };
export type AuditInput = { id: string; createdAt: string; scores: Scores; findings: Finding[] };
export type RoadmapStep = { title: string; text: string; href: string };
export type DashboardInputs = {
  today: string;
  requests: ProcurementRequest[];
  suppliers: Pick<Supplier, "id" | "name" | "approved">[];
  audit: AuditInput | null;
  contracts: ContractInput[];
  /** The next unticked check on the startup roadmap, if the business has one. */
  roadmapNext: RoadmapStep | null;
};

// ---------- shared helpers ----------
export const ref = {
  request: (id: string) => `request:${id}`,
  finding: (id: string) => `finding:${id}`,
  evidence: (id: string) => `evidence:${id}`,
  audit: (id: string) => `audit:${id}`,
};
const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const round1 = (n: number) => Math.round(n * 10) / 10;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const outOf5 = (n: number | null) => (n == null ? "—" : `${n.toFixed(1)} / 5`);
const percent = (n: number | null) => (n == null ? "—" : `${Math.round(n)}%`);
const signedGbp = (n: number) => (n > 0 ? `+${gbp(n)}` : gbp(n));
/** Rolling 12 months, like the supplier KPIs (P1-8). */
const inLastYear = (iso: string | null, today: string) => Boolean(iso && iso.slice(0, 10) > addDays(today, -365) && iso.slice(0, 10) <= today);

export const findingHref = (auditId: string, findingId: string) => `/health-audit/results/${auditId}/findings/${findingId}`;
export const requestHref = (id: string) => `/procurement/requests/${id}`;

// ---------- the pipeline ----------
export const PIPELINE_STAGES = ["Recommended", "Planned", "Quotes requested", "Underway", "Completed"] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

/** Where a request sits on the dashboard's stage tracker. Awarded work that hasn't reached its start date is "Planned". */
export function pipelineStage(r: Pick<ProcurementRequest, "status" | "startDate">, today: string): PipelineStage | null {
  if (r.status === "cancelled") return null;
  if (r.status === "quotes") return "Quotes requested";
  if (r.status === "completed") return "Completed";
  return r.startDate && r.startDate > today ? "Planned" : "Underway";
}

/** Open audit findings SMB can help with and nobody has acted on yet: the "Recommended" stage. */
export const recommended = (audit: AuditInput | null) =>
  audit ? audit.findings.filter((f) => f.status === "open" && f.category && !f.requestId) : [];

export const waitingSignOff = (r: ProcurementRequest) => r.status === "underway" && r.milestones.length > 0 && allAccepted(r.milestones);
const isLive = (r: ProcurementRequest) => r.status === "underway" || r.status === "completed";
const supplierErrors = (r: ProcurementRequest) => r.returns.filter((e) => e.category === "supplier_error").length;

/** Distinct requests that need a decision from the customer (the procurement to-do list). */
export function awaitingDecision(requests: ProcurementRequest[], today: string): Todo[] {
  const seen = new Set<string>();
  return todos(requests, today).filter((t) => (seen.has(t.requestId) ? false : (seen.add(t.requestId), true)));
}

// ---------- building the figures ----------
type Ctx = DashboardInputs & {
  committed: ProcurementRequest[];
  rated: ProcurementRequest[];
};

function figure(section: Figure["section"], key: string, kind: FigureKind, position: number, label: string, value: number | null, display: string, sources: SourceRef[], note: string | null = null, tone: Tone | null = null): Figure {
  return { section, key, kind, position, label, value, display, note, tone, sources: [...new Set(sources)] };
}
const reqRefs = (rs: ProcurementRequest[]) => rs.map((r) => ref.request(r.id));
const findingRefs = (fs: Finding[]) => fs.map((f) => ref.finding(f.id));

/** Up to 8 bars; anything beyond the 7 largest is folded into "Other". */
function foldBars<T extends { label: string; value: number; sources: SourceRef[] }>(rows: T[], fmt: (v: number) => string): { label: string; value: number; display: string; sources: SourceRef[] }[] {
  const sorted = [...rows].sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  const head = sorted.length > 8 ? sorted.slice(0, 7) : sorted;
  const tail = sorted.length > 8 ? sorted.slice(7) : [];
  const out = head.map((r) => ({ label: r.label, value: r.value, display: fmt(r.value), sources: r.sources }));
  if (tail.length) {
    const v = tail.reduce((a, r) => a + r.value, 0);
    out.push({ label: "Other", value: v, display: fmt(v), sources: tail.flatMap((r) => r.sources) });
  }
  return out;
}

function costFigures(c: Ctx): Figure[] {
  const s = "cost" as const;
  const total = c.committed.reduce((a, r) => a + (r.awardedPrice ?? 0), 0);
  const done = c.committed.filter((r) => r.status === "completed");
  const withBudget = c.committed.filter((r) => (r.budget ?? 0) > 0 && (r.awardedPrice ?? 0) > 0);
  const delta = withBudget.reduce((a, r) => a + (r.budget! - r.awardedPrice!), 0);
  const changed = c.committed.filter((r) => r.baselinePrice != null && r.awardedPrice != null && r.awardedPrice !== r.baselinePrice);
  const changeSum = changed.reduce((a, r) => a + (r.awardedPrice! - r.baselinePrice!), 0);
  const savings = c.audit ? c.audit.findings.filter((f) => f.status === "open" && f.type === "savings") : [];

  const byCat = new Map<string, ProcurementRequest[]>();
  for (const r of c.committed) byCat.set(r.category, [...(byCat.get(r.category) ?? []), r]);
  const bars = foldBars([...byCat].map(([cat, rs]) => ({ label: cat, value: rs.reduce((a, r) => a + (r.awardedPrice ?? 0), 0), sources: reqRefs(rs) })), (v) => gbp(v));

  return [
    figure(s, "tile", "tile", 0, "Cost", c.committed.length ? total : null, c.committed.length ? gbp(total) : "—", reqRefs(c.committed),
      c.committed.length ? `Committed in the last 12 months · ${plural(c.committed.length, "job")}` : "Nothing committed yet"),
    !c.audit
      ? figure(s, "flag", "flag", 1, "Savings", null, "Run the free audit to look for savings", [], null, "neutral")
      : savings.length
        ? figure(s, "flag", "flag", 1, "Savings", savings.length, `${plural(savings.length, "savings opportunity", "savings opportunities")} found`, findingRefs(savings), null, "warn")
        : figure(s, "flag", "flag", 1, "Savings", 0, "No savings flagged by your audit", [], null, "good"),
    figure(s, "committed", "kpi", 2, "Committed", total, gbp(total), reqRefs(c.committed), "Agreed prices, last 12 months"),
    figure(s, "completed", "kpi", 3, "Spent on finished work", done.reduce((a, r) => a + (r.awardedPrice ?? 0), 0), gbp(done.reduce((a, r) => a + (r.awardedPrice ?? 0), 0)), reqRefs(done), plural(done.length, "finished job")),
    figure(s, "budget", "kpi", 4, "Against budget", withBudget.length ? delta : null,
      withBudget.length ? (delta >= 0 ? `${gbp(delta)} under` : `${gbp(-delta)} over`) : "—", reqRefs(withBudget),
      withBudget.length ? `Across ${plural(withBudget.length, "job")} with a budget` : "Shows when a job with a budget is awarded", withBudget.length ? (delta >= 0 ? "good" : "bad") : null),
    figure(s, "changes", "kpi", 5, "Agreed price changes", changeSum, changed.length ? signedGbp(changeSum) : "None", reqRefs(changed), changed.length ? plural(changed.length, "job") : "No price changes agreed"),
    ...bars.map((b, i) => figure(s, `bar-${i}`, "bar", 10 + i, b.label, b.value, b.display, b.sources)),
  ];
}

function timeFigures(c: Ctx): Figure[] {
  const s = "time" as const;
  const finished = c.rated;
  const onTime = finished.filter((r) => r.rating!.onTime);
  const onTimePct = finished.length ? (onTime.length * 100) / finished.length : null;
  const overdue = c.requests.filter((r) => r.status === "underway" && r.finishDate && c.today > r.finishDate);
  const awarded = c.committed.filter((r) => r.awardedAt);
  const toAward = mean(awarded.map((r) => Math.max(0, daysBetween(r.createdAt, r.awardedAt!))));
  const upcoming = c.requests
    .filter((r) => r.status === "underway" && r.finishDate && r.finishDate >= c.today)
    .sort((a, b) => a.finishDate!.localeCompare(b.finishDate!));
  const next = upcoming[0];

  const started = [...c.committed]
    .filter((r) => r.startDate && r.baselineFinishDate && r.startDate <= c.today)
    .sort((a, b) => (b.startDate ?? "").localeCompare(a.startDate ?? ""))
    .slice(0, 8);
  const bars = started.map((r) => {
    const planned = Math.max(1, daysBetween(r.startDate!, r.baselineFinishDate!));
    const actual = Math.max(0, daysBetween(r.startDate!, (r.completedAt ?? c.today).slice(0, 10)));
    return { r, planned, actual };
  });

  return [
    figure(s, "tile", "tile", 0, "Time", onTimePct == null ? null : Math.round(onTimePct), percent(onTimePct), reqRefs(finished),
      onTimePct == null ? "Shows once a job is finished" : "Jobs finished on time"),
    overdue.length
      ? figure(s, "flag", "flag", 1, "Overdue", overdue.length, `${plural(overdue.length, "job")} past the finish date`, reqRefs(overdue), null, "bad")
      : figure(s, "flag", "flag", 1, "Overdue", 0, "Nothing overdue", [], null, "good"),
    figure(s, "on-time", "kpi", 2, "Jobs finished on time", onTimePct == null ? null : Math.round(onTimePct), percent(onTimePct), reqRefs(finished),
      finished.length ? `${onTime.length} of ${plural(finished.length, "finished job")}` : "No finished jobs yet"),
    figure(s, "to-award", "kpi", 3, "Average days, request to award", toAward == null ? null : round1(toAward), toAward == null ? "—" : String(round1(toAward)), reqRefs(awarded), plural(awarded.length, "awarded job")),
    figure(s, "overdue", "kpi", 4, "Past the finish date", overdue.length, String(overdue.length), reqRefs(overdue), overdue.length ? "Check with the supplier" : "All live work on schedule", overdue.length ? "bad" : null),
    figure(s, "next", "kpi", 5, "Next finish date", null, next ? formatDate(next.finishDate) : "—", next ? [ref.request(next.id)] : [], next ? next.title : "Nothing underway"),
    ...bars.map((b, i) =>
      figure(s, `bar-${i}`, "bar", 10 + i, b.r.title, round1(b.actual / b.planned), `${b.actual} of ${plural(b.planned, "day")}`, [ref.request(b.r.id)], null, b.actual > b.planned ? "warn" : null)),
  ];
}

function qualityFigures(c: Ctx): Figure[] {
  const s = "quality" as const;
  const avgQ = mean(c.rated.map((r) => r.rating!.quality));
  const live = c.committed;
  const errorJobs = live.filter((r) => supplierErrors(r) > 0);
  const errors = live.reduce((a, r) => a + supplierErrors(r), 0);
  const clean = c.rated.filter((r) => supplierErrors(r) === 0);
  const cleanPct = c.rated.length ? (clean.length * 100) / c.rated.length : null;
  const used = [...new Set(live.map((r) => r.awardedTo).filter((x): x is string => Boolean(x)))];
  // The customer's supplier list holds the approved panel; anyone missing from it isn't on it today.
  const offPanel = used.filter((id) => !c.suppliers.find((x) => x.id === id)?.approved);
  const name = (id: string) => c.suppliers.find((x) => x.id === id)?.name ?? "A supplier no longer listed";

  const bySupplier = used
    .map((id) => {
      const rs = c.rated.filter((r) => r.awardedTo === id);
      return { label: name(id), value: mean(rs.map((r) => r.rating!.quality)), sources: reqRefs(rs) };
    })
    .filter((b): b is { label: string; value: number; sources: SourceRef[] } => b.value != null);
  const bars = foldBars(bySupplier.map((b) => ({ ...b, value: round1(b.value) })), (v) => `${v.toFixed(1)} / 5`);

  return [
    figure(s, "tile", "tile", 0, "Quality", avgQ == null ? null : round1(avgQ), outOf5(avgQ), reqRefs(c.rated),
      avgQ == null ? "Shows once you rate finished work" : `Average quality rating · ${plural(c.rated.length, "job")}`),
    !used.length
      ? figure(s, "flag", "flag", 1, "Approved panel", null, "No suppliers used yet", [], null, "neutral")
      : offPanel.length
        ? figure(s, "flag", "flag", 1, "Approved panel", offPanel.length, `${plural(offPanel.length, "supplier")} not on the approved panel now`, reqRefs(live.filter((r) => offPanel.includes(r.awardedTo!))), null, "warn")
        : figure(s, "flag", "flag", 1, "Approved panel", 0, "All suppliers on the approved panel", reqRefs(live), null, "good"),
    figure(s, "avg-quality", "kpi", 2, "Average quality", avgQ == null ? null : round1(avgQ), outOf5(avgQ), reqRefs(c.rated), plural(c.rated.length, "rated job")),
    figure(s, "returns", "kpi", 3, "Work returned for supplier errors", errors, String(errors), reqRefs(errorJobs), errors ? plural(errorJobs.length, "job") : "No rework needed", errors ? "warn" : null),
    figure(s, "no-rework", "kpi", 4, "Finished with no rework", cleanPct == null ? null : Math.round(cleanPct), percent(cleanPct), reqRefs(clean), c.rated.length ? `${clean.length} of ${plural(c.rated.length, "finished job")}` : "No finished jobs yet"),
    figure(s, "suppliers", "kpi", 5, "Suppliers used", used.length, String(used.length), reqRefs(live), "Last 12 months"),
    ...bars.map((b, i) => figure(s, `bar-${i}`, "bar", 10 + i, b.label, b.value, b.display, b.sources)),
  ];
}

function satisfactionFigures(c: Ctx): Figure[] {
  const s = "satisfaction" as const;
  const avg = mean(c.rated.map((r) => r.rating!.satisfaction));
  const waiting = c.requests.filter(waitingSignOff);
  const happy = c.rated.filter((r) => r.rating!.satisfaction >= 4);
  const happyPct = c.rated.length ? (happy.length * 100) / c.rated.length : null;
  const dims = (["time", "cost", "quality"] as const).map((k) => ({ label: { time: "Time", cost: "Cost", quality: "Quality" }[k], value: mean(c.rated.map((r) => r.rating![k])) }));

  return [
    figure(s, "tile", "tile", 0, "Satisfaction", avg == null ? null : round1(avg), outOf5(avg), reqRefs(c.rated), avg == null ? "Shows once you rate finished work" : "Your ratings of finished work"),
    waiting.length
      ? figure(s, "flag", "flag", 1, "Sign-off", waiting.length, `${plural(waiting.length, "job")} waiting for your sign-off`, reqRefs(waiting), null, "warn")
      : figure(s, "flag", "flag", 1, "Sign-off", 0, "Nothing waiting for your sign-off", [], null, "good"),
    figure(s, "avg-rating", "kpi", 2, "Average rating", avg == null ? null : round1(avg), outOf5(avg), reqRefs(c.rated), "Mean of your Time, Cost and Quality ratings"),
    figure(s, "given", "kpi", 3, "Ratings given", c.rated.length, String(c.rated.length), reqRefs(c.rated), "Last 12 months"),
    figure(s, "waiting", "kpi", 4, "Waiting for your sign-off", waiting.length, String(waiting.length), reqRefs(waiting), waiting.length ? "All milestones accepted" : "Nothing to sign off", waiting.length ? "warn" : null),
    figure(s, "four-plus", "kpi", 5, "Rated 4 or more", happyPct == null ? null : Math.round(happyPct), percent(happyPct), reqRefs(happy), c.rated.length ? `${happy.length} of ${plural(c.rated.length, "job")}` : "No ratings yet"),
    ...dims.filter((d) => d.value != null).map((d, i) => figure(s, `bar-${i}`, "bar", 10 + i, d.label, round1(d.value!), outOf5(d.value), reqRefs(c.rated))),
  ];
}

function pipelineFigures(c: Ctx): Figure[] {
  const s = "pipeline" as const;
  const rec = recommended(c.audit);
  const at = (st: PipelineStage) => c.requests.filter((r) => pipelineStage(r, c.today) === st);
  const stages: Record<PipelineStage, SourceRef[]> = {
    Recommended: findingRefs(rec),
    Planned: reqRefs(at("Planned")),
    "Quotes requested": reqRefs(at("Quotes requested")),
    Underway: reqRefs(at("Underway")),
    Completed: reqRefs(at("Completed")),
  };
  const total = Object.values(stages).reduce((a, x) => a + x.length, 0);
  const decide = awaitingDecision(c.requests, c.today);
  const kpi = (key: string, st: PipelineStage, pos: number, note: string) => figure(s, key, "kpi", pos, st, stages[st].length, String(stages[st].length), stages[st], note);

  return [
    figure(s, "tile", "tile", 0, "Procurement pipeline", total, String(total), Object.values(stages).flat(),
      `${stages.Underway.length + stages.Planned.length} underway · ${stages.Completed.length} completed`),
    decide.length
      ? figure(s, "flag", "flag", 1, "Your decision", decide.length, `${plural(decide.length, "job")} awaiting your decision`, decide.map((t) => ref.request(t.requestId)), null, "warn")
      : figure(s, "flag", "flag", 1, "Your decision", 0, "Nothing awaiting your decision", [], null, "good"),
    kpi("recommended", "Recommended", 2, c.audit ? "From your latest health audit" : "Run the free audit for recommendations"),
    kpi("quotes", "Quotes requested", 3, "Waiting for or comparing quotes"),
    kpi("underway", "Underway", 4, stages.Planned.length ? `Plus ${stages.Planned.length} planned to start` : "Work in progress"),
    kpi("completed", "Completed", 5, "Signed off"),
    ...PIPELINE_STAGES.map((st, i) => figure(s, `bar-${i}`, "bar", 10 + i, st, stages[st].length, String(stages[st].length), stages[st])),
  ];
}

const RISKY = (f: Finding) => f.status === "open" && (f.type === "risk" || f.type === "compliance");

function riskFigures(c: Ctx): Figure[] {
  const s = "risk" as const;
  const alerts = c.audit ? c.audit.findings.filter(RISKY) : [];
  const high = alerts.filter((f) => f.severity === "high");
  const soon = c.contracts.filter((k) => k.autoRenews && k.renewalDate && k.renewalDate >= c.today && k.renewalDate <= addDays(c.today, 90));
  const compliance = c.audit?.scores.pillars.find((p) => p.id === "compliance")?.score ?? null;
  const auditRef = c.audit ? [ref.audit(c.audit.id)] : [];
  const pillarBars = c.audit
    ? PILLARS.flatMap((p) => {
        const score = c.audit!.scores.pillars.find((x) => x.id === p.id)?.score;
        return score == null ? [] : [{ id: p.id as PillarId, label: p.label, score }];
      })
    : [];

  return [
    figure(s, "tile", "tile", 0, "Risk & compliance", c.audit ? alerts.length : null, c.audit ? String(alerts.length) : "—", findingRefs(alerts),
      c.audit ? "Open alerts from your health audit" : "Run the free audit to check"),
    soon.length
      ? figure(s, "flag", "flag", 1, "Renewals", soon.length, `${plural(soon.length, "contract")} auto-renew in 90 days`, soon.map((k) => ref.evidence(k.id)), null, "warn")
      : c.contracts.length
        ? figure(s, "flag", "flag", 1, "Renewals", 0, "No auto-renewals in the next 90 days", [], null, "good")
        : figure(s, "flag", "flag", 1, "Renewals", null, "Add your contracts to check renewals", [], null, "neutral"),
    figure(s, "alerts", "kpi", 2, "Open alerts", c.audit ? alerts.length : null, c.audit ? String(alerts.length) : "—", findingRefs(alerts), "Risk and compliance findings"),
    figure(s, "high", "kpi", 3, "High severity", c.audit ? high.length : null, c.audit ? String(high.length) : "—", findingRefs(high), high.length ? "Deal with these first" : "None open", high.length ? "bad" : null),
    figure(s, "renewals", "kpi", 4, "Auto-renewals in 90 days", soon.length, String(soon.length), soon.map((k) => ref.evidence(k.id)), c.contracts.length ? `From ${plural(c.contracts.length, "contract")} you’ve added` : "No contracts added yet", soon.length ? "warn" : null),
    figure(s, "compliance", "kpi", 5, "Compliance & risk score", compliance, compliance == null ? "Not scored yet" : `${compliance}/100`, auditRef, "Health audit pillar"),
    ...pillarBars.map((b, i) =>
      figure(s, `bar-${i}`, "bar", 10 + i, b.label, b.score, String(b.score), [...auditRef, ...findingRefs(alerts.filter((f) => f.pillar === b.id))])),
  ];
}

function overviewFigures(c: Ctx): Figure[] {
  if (!c.audit || c.audit.scores.overall == null) return [];
  const a = ref.audit(c.audit.id);
  return [
    figure("overview", "health", "health", 0, "Business health score", c.audit.scores.overall, String(c.audit.scores.overall), [a], `Scored on ${c.audit.scores.coverage} of 8 pillars`),
    ...PILLARS.flatMap((p, i) => {
      const score = c.audit!.scores.pillars.find((x) => x.id === p.id)?.score;
      return score == null ? [] : [figure("overview", `pillar-${p.id}`, "bar", 10 + i, p.short, score, String(score), [a])];
    }),
  ];
}

/** Every figure on the dashboard, with the records behind each one. */
export function buildFigures(inputs: DashboardInputs): Figure[] {
  const committed = inputs.requests.filter((r) => isLive(r) && inLastYear(r.awardedAt, inputs.today));
  const rated = inputs.requests.filter((r) => r.status === "completed" && r.rating && inLastYear(r.completedAt, inputs.today));
  const c: Ctx = { ...inputs, committed, rated };
  return [...overviewFigures(c), ...costFigures(c), ...timeFigures(c), ...qualityFigures(c), ...satisfactionFigures(c), ...pipelineFigures(c), ...riskFigures(c)];
}

/** A short fingerprint of the figures: a stored snapshot is replaced only when this changes. */
export function figuresHash(figures: Figure[]): string {
  const text = JSON.stringify(figures.map((f) => [f.section, f.key, f.kind, f.position, f.label, f.value, f.display, f.note, f.tone, [...f.sources].sort()]));
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ ch, 0x5bd1e995) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0") + text.length.toString(16);
}

// ---------- reading figures back ----------
export const sectionFigures = (figures: Figure[], section: Figure["section"]) =>
  figures.filter((f) => f.section === section).sort((a, b) => a.position - b.position);
export const findFigure = (figures: Figure[], section: Figure["section"], key: string) => figures.find((f) => f.section === section && f.key === key) ?? null;

// ---------- what to do next ----------
export type Action = { title: string; impact: string; href: string; cta: string };

const findingAction = (auditId: string) => (f: Finding): Action => ({
  title: f.title,
  impact: f.value ?? `${f.severity === "high" ? "High priority" : f.severity === "medium" ? "Medium priority" : "Low priority"} · ${f.timeline === "Now" ? "do it now" : `within ${f.timeline}`}`,
  href: findingHref(auditId, f.id),
  cta: f.category ? "Let SMB handle this" : "See what to do",
});
const todoAction = (t: Todo): Action => ({ title: t.title, impact: t.text, href: requestHref(t.requestId), cta: t.action });

/** "Next on your critical path": a decision on a job first, then the roadmap, then the most serious finding. */
export function nextTask(inputs: DashboardInputs): Action | null {
  const order = { bad: 0, warn: 1, good: 2, neutral: 3 } as const;
  const t = [...todos(inputs.requests, inputs.today)].sort((a, b) => order[a.tone] - order[b.tone])[0];
  if (t) return todoAction(t);
  if (inputs.roadmapNext) return { ...inputs.roadmapNext, impact: inputs.roadmapNext.text, cta: "Open the roadmap" };
  const f = inputs.audit ? quickWins(inputs.audit.findings, 1)[0] : undefined;
  return f && inputs.audit ? findingAction(inputs.audit.id)(f) : null;
}

/** Quick wins from the latest audit, each with "Let SMB handle this". */
export const dashboardQuickWins = (audit: AuditInput | null, n = 3): Action[] => (audit ? quickWins(audit.findings, n).map(findingAction(audit.id)) : []);

/** Recommended actions for a section, linked to the finding or job they act on. */
export function sectionActions(section: SectionId, inputs: DashboardInputs): Action[] {
  const open = inputs.audit ? rankFindings(inputs.audit.findings.filter((f) => f.status === "open")) : [];
  const fromFindings = (fs: Finding[]) => (inputs.audit ? fs.slice(0, 3).map(findingAction(inputs.audit.id)) : []);
  const jobs = awaitingDecision(inputs.requests, inputs.today);
  switch (section) {
    case "cost":
      return fromFindings(open.filter((f) => f.type === "savings" || f.pillar === "spend" || f.pillar === "financial"));
    case "time":
      return jobs.slice(0, 3).map(todoAction);
    case "quality":
      return jobs.filter((t) => /milestone|change/i.test(t.text)).slice(0, 3).map(todoAction);
    case "satisfaction":
      return inputs.requests.filter(waitingSignOff).slice(0, 3).map((r) => ({ title: `Rate ${r.title}`, impact: "All milestones accepted", href: requestHref(r.id), cta: "Sign off" }));
    case "pipeline":
      return [...jobs.filter((t) => t.action === "Compare").map(todoAction), ...fromFindings(recommended(inputs.audit))].slice(0, 3);
    case "risk":
      return fromFindings(open.filter((f) => f.type === "risk" || f.type === "compliance"));
  }
}

// ---------- the records behind a figure ----------
export type SourceRecord = { ref: SourceRef; kind: "request" | "finding" | "evidence" | "audit"; title: string; sub: string; href: string };

/** Turns a figure's source ids into the records to list. Records deleted since are counted, not shown. */
export function resolveSources(sources: SourceRef[], inputs: DashboardInputs): { records: SourceRecord[]; missing: number } {
  const records: SourceRecord[] = [];
  let missing = 0;
  for (const s of sources) {
    const i = s.indexOf(":");
    const kind = s.slice(0, i);
    const id = s.slice(i + 1);
    if (kind === "request") {
      const r = inputs.requests.find((x) => x.id === id);
      if (!r) { missing++; continue; }
      const st = pipelineStage(r, inputs.today) ?? "Cancelled";
      records.push({ ref: s, kind, title: r.title, sub: [categoryLabel(r.category), st, r.awardedPrice != null ? gbp(r.awardedPrice) : null].filter(Boolean).join(" · "), href: requestHref(r.id) });
    } else if (kind === "finding") {
      const f = inputs.audit?.findings.find((x) => x.id === id);
      if (!f || !inputs.audit) { missing++; continue; }
      const pillar = PILLARS.find((p) => p.id === f.pillar)?.label ?? "";
      records.push({ ref: s, kind, title: f.title, sub: `${f.severity === "high" ? "High" : f.severity === "medium" ? "Medium" : "Low"} · ${pillar}`, href: findingHref(inputs.audit.id, f.id) });
    } else if (kind === "evidence") {
      const k = inputs.contracts.find((x) => x.id === id);
      if (!k) { missing++; continue; }
      records.push({ ref: s, kind, title: k.counterparty ? `${k.title} (${k.counterparty})` : k.title, sub: k.renewalDate ? `Renews ${formatDate(k.renewalDate)}${k.autoRenews ? " automatically" : ""}` : "No renewal date", href: "/health-audit/deepen/contracts" });
    } else if (kind === "audit") {
      if (inputs.audit?.id !== id) { missing++; continue; }
      records.push({ ref: s, kind, title: "Your business health audit", sub: `Run ${formatDate(inputs.audit.createdAt)}`, href: `/health-audit/results/${id}` });
    } else missing++;
  }
  return { records, missing };
}

/** The requests behind a section's numbers, for "Procurements behind these numbers". */
export function sectionRequests(figures: Figure[], section: SectionId, requests: ProcurementRequest[]): ProcurementRequest[] {
  const ids = new Set(sectionFigures(figures, section).flatMap((f) => f.sources.filter((s) => s.startsWith("request:")).map((s) => s.slice(8))));
  return requests.filter((r) => ids.has(r.id));
}

// ---------- Level 3: the record's own scores ----------
export type RecordScore = { label: string; value: string; note: string };
/** Time, Cost, Quality and Satisfaction for one job, as on the prototype's record. */
export function recordScores(r: ProcurementRequest, today: string): RecordScore[] {
  const time =
    r.status === "completed"
      ? r.rating?.onTime === false ? "Finished late" : "Finished on time"
      : r.status === "underway"
        ? r.finishDate && today > r.finishDate ? "Past the finish date" : r.finishDate ? `Due ${formatDate(r.finishDate)}` : "On track"
        : "Not started";
  const cost = r.awardedPrice != null ? gbp(r.awardedPrice) : r.quotes.length ? `${plural(r.quotes.length, "quote")} in` : "Waiting for quotes";
  return [
    { label: "Time", value: time, note: "Finish against the agreed date" },
    { label: "Cost", value: cost, note: r.baselinePrice != null && r.awardedPrice !== r.baselinePrice ? `Was ${gbp(r.baselinePrice)} before agreed changes` : "Fixed price for the agreed scope" },
    { label: "Quality", value: r.rating ? `${r.rating.quality} / 5` : "Not yet scored", note: "Your rating at sign-off" },
    { label: "Your satisfaction", value: r.rating ? `${r.rating.satisfaction.toFixed(1)} / 5` : "After completion", note: "Mean of your three ratings" },
  ];
}
