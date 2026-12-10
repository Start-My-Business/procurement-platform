import { describe, expect, it } from "vitest";
import type { Finding } from "@/lib/audit/domain";
import type { Milestone, ProcurementRequest, Rating } from "@/lib/procurement/domain";
import {
  buildFigures,
  findFigure,
  figuresHash,
  nextTask,
  pipelineStage,
  recordScores,
  resolveSources,
  sectionActions,
  sectionFigures,
  sectionRequests,
  SECTIONS,
  type AuditInput,
  type DashboardInputs,
} from "./domain";

const TODAY = "2026-12-10";
const ms = (id: string, status: Milestone["status"]): Milestone => ({ id, position: 0, label: id, status, note: null, submittedAt: null, acceptedAt: null });
const rating = (time: number, cost: number, quality: number, onTime = true): Rating => ({ time, cost, quality, satisfaction: (time + cost + quality) / 3, onTime });
const req = (id: string, over: Partial<ProcurementRequest> = {}): ProcurementRequest => ({
  id, title: `Job ${id}`, category: "SEO", need: "need", budget: null, neededBy: null,
  scope: { summary: "", deliverables: ["a"], acceptance: [], assumptions: [], questions: [] },
  weights: { time: 25, cost: 35, quality: 25, satisfaction: 15 }, status: "quotes", scopeType: "custom", packageId: null, base: null,
  quoteDeadline: null, message: null, awardedTo: null, awardedPrice: null, baselinePrice: null, startDate: null, finishDate: null,
  baselineFinishDate: null, awardedAt: null, completedAt: null, rating: null, createdAt: "2026-11-01T00:00:00Z",
  invites: [], quotes: [], milestones: [], returns: [], changes: [], termsAcceptance: null, ...over,
});
const awarded = (id: string, over: Partial<ProcurementRequest> = {}) =>
  req(id, { status: "underway", awardedTo: "s1", awardedPrice: 1000, baselinePrice: 1000, awardedAt: "2026-11-06T00:00:00Z", startDate: "2026-11-10", finishDate: "2026-12-20", baselineFinishDate: "2026-12-20", ...over });
const done = (id: string, r: Rating, over: Partial<ProcurementRequest> = {}) =>
  awarded(id, { status: "completed", completedAt: "2026-12-01T00:00:00Z", rating: r, finishDate: "2026-12-01", baselineFinishDate: "2026-11-30", ...over });
const finding = (id: string, over: Partial<Finding> = {}): Finding => ({
  id, ruleId: id, pillar: "compliance", title: `Finding ${id}`, detail: "", severity: "medium", type: "risk", action: "", timeline: "30 days",
  category: "Legal assistance & contracts", value: null, source: "public", status: "open", requestId: null, ...over,
});
const audit = (findings: Finding[]): AuditInput => ({
  id: "a1", createdAt: "2026-12-05T00:00:00Z", findings,
  scores: { overall: 64, coverage: 3, pillars: [{ id: "compliance", checks: 2, score: 50 }, { id: "digital", checks: 3, score: 67 }, { id: "governance", checks: 1, score: 75 }, { id: "spend", checks: 0, score: null }] as AuditInput["scores"]["pillars"] },
});
const inputs = (over: Partial<DashboardInputs> = {}): DashboardInputs => ({
  today: TODAY, requests: [], suppliers: [{ id: "s1", name: "Pixel & Post", approved: true }, { id: "s2", name: "Ledger Co", approved: true }],
  audit: null, contracts: [], roadmapNext: null, ...over,
});
const fig = (i: DashboardInputs, section: Parameters<typeof findFigure>[1], key: string) => findFigure(buildFigures(i), section, key)!;

describe("the pipeline stage tracker", () => {
  it("recommended → planned → quotes requested → underway → completed", () => {
    expect(pipelineStage(req("q"), TODAY)).toBe("Quotes requested");
    expect(pipelineStage(awarded("p", { startDate: "2027-01-12" }), TODAY)).toBe("Planned");
    expect(pipelineStage(awarded("u"), TODAY)).toBe("Underway");
    expect(pipelineStage(done("c", rating(5, 4, 5)), TODAY)).toBe("Completed");
    expect(pipelineStage(req("x", { status: "cancelled" }), TODAY)).toBeNull();
  });
});

describe("every section has a tile, a flag and four KPIs", () => {
  it("in an empty account too, without inventing numbers", () => {
    const f = buildFigures(inputs());
    for (const s of SECTIONS) {
      const mine = sectionFigures(f, s);
      expect(mine.filter((x) => x.kind === "tile")).toHaveLength(1);
      expect(mine.filter((x) => x.kind === "flag")).toHaveLength(1);
      expect(mine.filter((x) => x.kind === "kpi")).toHaveLength(4);
    }
    expect(fig(inputs(), "time", "tile")).toMatchObject({ value: null, display: "—", note: "Shows once a job is finished" });
    expect(fig(inputs(), "cost", "flag").display).toBe("Run the free audit to look for savings");
    expect(fig(inputs(), "risk", "tile").display).toBe("—");
    expect(sectionFigures(f, "overview")).toEqual([]); // no audit, no health score
  });
});

describe("Cost", () => {
  const i = inputs({
    requests: [
      awarded("a", { awardedPrice: 1650, baselinePrice: 1650, budget: 2000, category: "Bookkeeping & accounting" }),
      done("b", rating(5, 4, 5), { awardedPrice: 345, baselinePrice: 300 }),
      awarded("old", { awardedAt: "2025-10-01T00:00:00Z", awardedPrice: 9999 }), // over 12 months ago
      req("q", { budget: 500 }), // not awarded
    ],
    audit: audit([finding("s1", { type: "savings", pillar: "spend" }), finding("s2", { type: "savings", status: "done" })]),
  });
  it("commits agreed prices from the last 12 months, and links exactly those jobs", () => {
    expect(fig(i, "cost", "tile")).toMatchObject({ value: 1995, display: "£1,995", sources: ["request:a", "request:b"] });
    expect(fig(i, "cost", "completed")).toMatchObject({ value: 345, sources: ["request:b"] });
    expect(fig(i, "cost", "budget")).toMatchObject({ value: 350, display: "£350 under", tone: "good", sources: ["request:a"] });
    expect(fig(i, "cost", "changes")).toMatchObject({ value: 45, display: "+£45", sources: ["request:b"] });
  });
  it("flags open savings findings as a count, never a £ estimate (P3-4)", () => {
    expect(fig(i, "cost", "flag")).toMatchObject({ value: 1, display: "1 savings opportunity found", sources: ["finding:s1"] });
  });
  it("breaks committed spend down by category, largest first", () => {
    const bars = sectionFigures(buildFigures(i), "cost").filter((f) => f.kind === "bar");
    expect(bars.map((b) => [b.label, b.display, b.sources])).toEqual([
      ["Bookkeeping & accounting", "£1,650", ["request:a"]],
      ["SEO", "£345", ["request:b"]],
    ]);
  });
  it("folds more than 8 categories into Other", () => {
    const cats = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];
    const many = inputs({ requests: cats.map((c, n) => awarded(c, { category: c, awardedPrice: 100 + n })) });
    const bars = sectionFigures(buildFigures(many), "cost").filter((f) => f.kind === "bar");
    expect(bars).toHaveLength(8);
    expect(bars[7]).toMatchObject({ label: "Other", value: 100 + 101 + 102, sources: ["request:C", "request:B", "request:A"] });
  });
});

describe("Time", () => {
  const i = inputs({
    requests: [
      done("on", rating(5, 5, 5, true)),
      done("late", rating(2, 4, 4, false)),
      awarded("over", { finishDate: "2026-12-05" }),
      awarded("next", { finishDate: "2026-12-14", createdAt: "2026-11-01T00:00:00Z", awardedAt: "2026-11-08T00:00:00Z" }),
    ],
  });
  it("measures finished jobs on time, and flags jobs past their finish date", () => {
    expect(fig(i, "time", "tile")).toMatchObject({ value: 50, display: "50%", sources: ["request:on", "request:late"] });
    expect(fig(i, "time", "flag")).toMatchObject({ display: "1 job past the finish date", tone: "bad", sources: ["request:over"] });
    expect(fig(i, "time", "next")).toMatchObject({ display: "14 Dec 2026", sources: ["request:next"] });
    expect(fig(i, "time", "to-award").value).toBe(5.5); // created 1 Nov; three awarded 6 Nov, one 8 Nov
  });
  it("shows actual against planned days", () => {
    const bar = sectionFigures(buildFigures(i), "time").find((f) => f.kind === "bar" && f.sources[0] === "request:late")!;
    expect(bar.display).toBe("21 of 20 days");
    expect(bar.tone).toBe("warn");
  });
});

describe("Quality and Satisfaction", () => {
  const i = inputs({
    requests: [
      done("a", rating(5, 4, 5), { awardedTo: "s1", returns: [{ id: "e", milestoneId: null, milestoneLabel: "x", category: "supplier_error", reason: "r", createdAt: "2026-11-20T00:00:00Z" }] }),
      done("b", rating(3, 3, 3), { awardedTo: "s2" }),
      awarded("w", { awardedTo: "s3", milestones: [ms("m1", "accepted")] }), // s3 isn't on the panel any more
    ],
  });
  it("averages quality, counts rework and checks the panel", () => {
    expect(fig(i, "quality", "tile")).toMatchObject({ value: 4, display: "4.0 / 5" });
    expect(fig(i, "quality", "returns")).toMatchObject({ value: 1, sources: ["request:a"] });
    expect(fig(i, "quality", "no-rework")).toMatchObject({ value: 50, sources: ["request:b"] });
    expect(fig(i, "quality", "flag")).toMatchObject({ display: "1 supplier not on the approved panel now", tone: "warn", sources: ["request:w"] });
  });
  it("averages satisfaction and counts jobs waiting for sign-off", () => {
    expect(fig(i, "satisfaction", "tile").display).toBe("3.8 / 5"); // (4.67 + 3) / 2
    expect(fig(i, "satisfaction", "flag")).toMatchObject({ display: "1 job waiting for your sign-off", sources: ["request:w"] });
    expect(fig(i, "satisfaction", "four-plus")).toMatchObject({ value: 50, sources: ["request:a"] });
  });
});

describe("Pipeline and Risk", () => {
  const i = inputs({
    requests: [req("q", { quotes: [{ supplierId: "s1" } as ProcurementRequest["quotes"][number]] }), awarded("p", { startDate: "2027-01-12" }), done("c", rating(4, 4, 4))],
    audit: audit([
      finding("rec", { type: "growth", category: "SEO" }),
      finding("taken", { requestId: "q" }),
      finding("hi", { severity: "high", type: "compliance", category: null }),
      finding("closed", { status: "dismissed" }),
    ]),
    contracts: [
      { id: "k1", title: "Card terminal", counterparty: "PayCo", renewalDate: "2027-01-20", autoRenews: true },
      { id: "k2", title: "Lease", counterparty: null, renewalDate: "2027-06-01", autoRenews: true },
    ],
  });
  it("counts each stage, with recommendations from open audit findings SMB can help with", () => {
    expect(fig(i, "pipeline", "recommended")).toMatchObject({ value: 1, sources: ["finding:rec"] });
    expect(fig(i, "pipeline", "tile")).toMatchObject({ value: 4, note: "1 underway · 1 completed" });
    expect(fig(i, "pipeline", "flag")).toMatchObject({ display: "1 job awaiting your decision", sources: ["request:q"] });
  });
  it("counts open risk and compliance alerts and renewals in the next 90 days", () => {
    expect(fig(i, "risk", "tile")).toMatchObject({ value: 2, sources: ["finding:taken", "finding:hi"] });
    expect(fig(i, "risk", "high")).toMatchObject({ value: 1, sources: ["finding:hi"] });
    expect(fig(i, "risk", "flag")).toMatchObject({ display: "1 contract auto-renew in 90 days", sources: ["evidence:k1"] });
    expect(fig(i, "risk", "compliance").display).toBe("50/100");
  });
  it("puts the health score and scored pillars on the overview", () => {
    const o = sectionFigures(buildFigures(i), "overview");
    expect(o[0]).toMatchObject({ kind: "health", value: 64, sources: ["audit:a1"] });
    expect(o.filter((f) => f.kind === "bar").map((f) => f.label)).toEqual(["Governance", "Compliance", "Digital"]);
  });
});

describe("clicking a number opens exactly the records behind it", () => {
  const i = inputs({
    requests: [awarded("a"), done("b", rating(4, 4, 4))],
    audit: audit([finding("f1")]),
    contracts: [{ id: "k1", title: "Lease", counterparty: null, renewalDate: "2027-01-01", autoRenews: true }],
  });
  it("resolves each kind of record, and counts ones that no longer exist", () => {
    const { records, missing } = resolveSources(["request:a", "finding:f1", "evidence:k1", "audit:a1", "request:gone", "finding:old", "bogus:1"], i);
    expect(records.map((r) => [r.kind, r.href])).toEqual([
      ["request", "/procurement/requests/a"],
      ["finding", "/health-audit/results/a1/findings/f1"],
      ["evidence", "/health-audit/deepen/contracts"],
      ["audit", "/health-audit/results/a1"],
    ]);
    expect(missing).toBe(3);
  });
  it("lists the procurements behind a section", () => {
    expect(sectionRequests(buildFigures(i), "satisfaction", i.requests).map((r) => r.id)).toEqual(["b"]);
  });
});

describe("finishing a job updates the numbers", () => {
  it("changes the figures and their fingerprint", () => {
    const before = inputs({ requests: [awarded("a", { milestones: [ms("m", "accepted")] })] });
    const after = inputs({ requests: [done("a", rating(5, 5, 5), { milestones: [ms("m", "accepted")] })] });
    expect(fig(before, "satisfaction", "waiting").value).toBe(1);
    expect(fig(after, "satisfaction", "waiting").value).toBe(0);
    expect(fig(after, "satisfaction", "tile").display).toBe("5.0 / 5");
    expect(fig(after, "pipeline", "completed").sources).toEqual(["request:a"]);
    expect(figuresHash(buildFigures(before))).not.toBe(figuresHash(buildFigures(after)));
    expect(figuresHash(buildFigures(after))).toBe(figuresHash(buildFigures(after)));
  });
});

describe("what to do next", () => {
  it("puts a decision on a job first, then the roadmap, then the top finding", () => {
    const f = audit([finding("f1", { severity: "high" })]);
    const roadmapNext = { title: "Business plan", text: "Write a one-page plan", href: "/toolkit?stage=plan" };
    expect(nextTask(inputs({ requests: [req("q", { quotes: [{ supplierId: "s1" } as ProcurementRequest["quotes"][number]] })], audit: f, roadmapNext }))).toMatchObject({ href: "/procurement/requests/q", cta: "Compare" });
    expect(nextTask(inputs({ audit: f, roadmapNext }))).toMatchObject({ href: "/toolkit?stage=plan" });
    expect(nextTask(inputs({ audit: f }))).toMatchObject({ href: "/health-audit/results/a1/findings/f1", cta: "Let SMB handle this" });
    expect(nextTask(inputs())).toBeNull();
  });
  it("recommends actions per section", () => {
    const i = inputs({ requests: [awarded("w", { milestones: [ms("m", "accepted")] })], audit: audit([finding("r1", { type: "risk" }), finding("g1", { type: "growth" })]) });
    expect(sectionActions("satisfaction", i)).toMatchObject([{ href: "/procurement/requests/w", cta: "Sign off" }]);
    expect(sectionActions("risk", i).map((a) => a.title)).toEqual(["Finding r1"]);
  });
});

describe("the record's scores", () => {
  it("shows Time, Cost, Quality and Satisfaction for one job", () => {
    expect(recordScores(done("a", rating(5, 4, 3), { awardedPrice: 1200, baselinePrice: 1000 }), TODAY).map((s) => s.value)).toEqual(["Finished on time", "£1,200", "3 / 5", "4.0 / 5"]);
    expect(recordScores(awarded("b", { finishDate: "2026-12-01" }), TODAY)[0].value).toBe("Past the finish date");
    expect(recordScores(req("c"), TODAY).map((s) => s.value)).toEqual(["Not started", "Waiting for quotes", "Not yet scored", "After completion"]);
  });
});
