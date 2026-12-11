import { describe, expect, it } from "vitest";
import {
  allAccepted,
  canReturnMilestone,
  canSubmitMilestone,
  cleanWeights,
  convertChangePrice,
  engagementWording,
  gbp,
  isUnchanged,
  markupFor,
  metrics,
  needsEngagementLetter,
  normaliseWeights,
  qualityScore,
  rankSuppliers,
  scopeDiff,
  scoreQuotes,
  signOffRating,
  stage,
  termsSideBySide,
  termsWording,
  timeStatus,
  todos,
  trackerSteps,
  withMarkup,
  withoutMarkup,
  type MarkupRule,
  type Milestone,
  type ProcurementRequest,
  type Quote,
  type Supplier,
  type Terms,
} from "./domain";

const supplier = (id: string, over: Partial<Supplier> = {}): Supplier => ({
  id, name: id, categories: ["SEO"], quality: 4, onTimePct: 90, csat: 4, jobs: 10, typicalDays: 10,
  priceBand: "££", location: null, notes: null, regulatedBy: null, approved: true, tier: "standard", suspendedAt: null, matchable: over.categories ?? ["SEO"], kpiTime: null, kpiQuality: null, kpiCost: null, ...over,
});

const quote = (supplierId: string, price: number, finishDate = "2026-12-11", over: Partial<Quote> = {}): Quote => ({
  supplierId, price, startDate: "2026-12-01", finishDate, notes: null, submittedAt: null, onTime: true, termsId: null, elId: null, ...over,
});

const milestone = (id: string, status: Milestone["status"]): Milestone => ({ id, position: 0, label: id, status, note: null, submittedAt: null, acceptedAt: null });

const request = (over: Partial<ProcurementRequest> = {}): ProcurementRequest => ({
  id: "r1", title: "Test", category: "SEO", need: "need", budget: null, neededBy: null,
  scope: { summary: "", deliverables: ["a"], acceptance: [], assumptions: [], questions: [] },
  weights: { time: 25, cost: 35, quality: 25, satisfaction: 15 }, status: "quotes", scopeType: "custom", packageId: null, base: null,
  quoteDeadline: null, message: null, awardedTo: null, awardedPrice: null, baselinePrice: null, startDate: null, finishDate: null,
  baselineFinishDate: null, awardedAt: null, completedAt: null, rating: null, createdAt: "2026-12-01T00:00:00Z",
  invites: [], quotes: [], milestones: [], returns: [], changes: [], termsAcceptance: null, ...over,
});

describe("money and markup", () => {
  it("formats pounds with thousands separators, and pence only when there are some", () => {
    expect(gbp(1234567)).toBe("£1,234,567");
    expect(gbp(560.87)).toBe("£560.87");
    expect(gbp(null)).toBe("—");
    expect(gbp(-2000)).toBe("-£2,000");
  });

  it("adds markup to the nearest pound and takes it off to the penny", () => {
    expect(withMarkup(1000, 15)).toBe(1150);
    expect(withMarkup(1435, 15)).toBe(1650);
    expect(withoutMarkup(644, 15)).toBe(560);
    expect(withoutMarkup(1000, 15)).toBe(869.57);
  });

  it("uses the supplier's rule, then the category's, then the platform fallback", () => {
    const rules: MarkupRule[] = [
      { id: "p", supplierId: null, category: null, percent: 15, isPlaceholder: true, note: null },
      { id: "c", supplierId: null, category: "SEO", percent: 12, isPlaceholder: false, note: null },
      { id: "s", supplierId: "a", category: null, percent: 20, isPlaceholder: false, note: null },
    ];
    expect(markupFor(rules, "a", "SEO")).toBe(20);
    expect(markupFor(rules, "b", "SEO")).toBe(12);
    expect(markupFor(rules, "b", "Logo design")).toBe(15);
    expect(markupFor([], "b", "Logo design")).toBe(30); // the default (B1)
  });

  it("converts a change request price into the other side's prices", () => {
    expect(convertChangePrice(600, "supplier", 15)).toEqual({ customerPrice: 690, supplierPrice: 600 });
    expect(convertChangePrice(644, "customer", 15)).toEqual({ customerPrice: 644, supplierPrice: 560 });
  });
});

describe("weights", () => {
  it("fills gaps and rejects out-of-range values", () => {
    expect(cleanWeights({ time: 50, cost: 500, quality: "x" })).toEqual({ time: 50, cost: 35, quality: 25, satisfaction: 15 });
  });
  it("normalises to 100", () => {
    const n = normaliseWeights({ time: 1, cost: 1, quality: 1, satisfaction: 1 });
    expect(n.time + n.cost + n.quality + n.satisfaction).toBeCloseTo(100);
  });
});

describe("scoreQuotes", () => {
  const suppliers = [supplier("a", { quality: 5, csat: 5 }), supplier("b", { quality: 3, csat: 3 })];

  it("gives the cheapest quote full cost marks and ranks best first", () => {
    const [first, second] = scoreQuotes(request({ quotes: [quote("a", 1000), quote("b", 500)] }), suppliers);
    expect(second.scores.cost).toBe(50);
    expect(first.scores.cost === 100 || second.scores.cost === 100).toBe(true);
    expect(first.total).toBeGreaterThanOrEqual(second.total);
  });

  it("takes 10 time points per day past the needed-by date", () => {
    expect(scoreQuotes(request({ neededBy: "2026-12-10", quotes: [quote("a", 100, "2026-12-13")] }), suppliers)[0].scores.time).toBe(70);
  });

  it("uses the measured zero-rework rate for quality once there is one", () => {
    expect(qualityScore(supplier("x", { quality: 5, kpiQuality: 60 }))).toBe(60);
    expect(qualityScore(supplier("x", { quality: 4 }))).toBe(80);
    expect(qualityScore(supplier("x", { quality: null }))).toBe(70);
  });

  it("returns nothing when there are no quotes", () => {
    expect(scoreQuotes(request(), suppliers)).toEqual([]);
  });
});

describe("standard scope vs custom scope", () => {
  const base = { deliverables: ["Three concepts", "Final files"], acceptance: ["SVG and PNG"] };

  it("is unchanged when only spacing or case differ", () => {
    expect(isUnchanged(scopeDiff(base, { deliverables: ["three concepts ", "Final files"], acceptance: ["svg and png"] }))).toBe(true);
  });

  it("lists added and removed deliverables and changed sign-off criteria", () => {
    const d = scopeDiff(base, { deliverables: ["Three concepts", "Brand guidelines"], acceptance: [] });
    expect(d).toEqual({ added: ["Brand guidelines"], removed: ["Final files"], acceptanceChanged: true });
    expect(isUnchanged(d)).toBe(false);
  });
});

describe("status", () => {
  it("reports quotes in", () => {
    expect(stage(request({ quotes: [quote("a", 1)] })).label).toBe("1 quote in");
  });
  it("uses three tracker steps for a standard order and four for quotes", () => {
    expect(trackerSteps("standard")).toEqual(["Ordered", "Underway", "Completed"]);
    expect(trackerSteps("custom")).toHaveLength(4);
    expect(stage(request({ status: "underway", scopeType: "standard" })).index).toBe(1);
    expect(stage(request({ status: "underway" })).index).toBe(2);
  });
  it("flags overdue work", () => {
    expect(timeStatus(request({ status: "underway", finishDate: "2026-12-01" }), "2026-12-05")).toEqual({ label: "Overdue", tone: "bad" });
  });
  it("summarises spend against budget", () => {
    const m = metrics([request({ status: "underway", budget: 1000, awardedPrice: 800, finishDate: "2027-01-01" })], "2026-12-05");
    expect(m).toMatchObject({ live: 1, onTime: 1, awarded: 800, budgetDelta: 200 });
  });
});

describe("milestones", () => {
  it("are marked complete by the supplier when open or returned", () => {
    expect(canSubmitMilestone(milestone("a", "open"))).toBe(true);
    expect(canSubmitMilestone(milestone("a", "returned"))).toBe(true);
    expect(canSubmitMilestone(milestone("a", "submitted"))).toBe(false);
  });
  it("can be returned once the supplier has marked them complete, even after acceptance", () => {
    expect(canReturnMilestone(milestone("a", "submitted"))).toBe(true);
    expect(canReturnMilestone(milestone("a", "accepted"))).toBe(true);
    expect(canReturnMilestone(milestone("a", "open"))).toBe(false);
  });
  it("must all be accepted before sign-off", () => {
    expect(allAccepted([milestone("a", "accepted"), milestone("b", "submitted")])).toBe(false);
    expect(allAccepted([milestone("a", "accepted")])).toBe(true);
  });
});

describe("sign-off", () => {
  it("makes satisfaction the mean of the three ratings and measures on time", () => {
    expect(signOffRating({ time: 4, cost: 5, quality: 3 }, "2026-12-10", "2026-12-10", " Good ")).toEqual({
      time: 4, cost: 5, quality: 3, satisfaction: 4, onTime: true, comment: "Good",
    });
    expect(signOffRating({ time: 5, cost: 4, quality: 4 }, "2026-12-10", "2026-12-11").onTime).toBe(false);
    expect(signOffRating({ time: 5, cost: 4, quality: 4 }, null, "2026-12-11").satisfaction).toBe(4.3);
  });
});

describe("terms", () => {
  it("uses the wording from the prototype, with the version", () => {
    expect(termsWording("1.0")).toBe("I confirm I have read and accept the supplier's terms of business (v1.0)");
    expect(engagementWording("2.1")).toBe("I acknowledge receipt of this letter of engagement (v2.1) and agree to its terms");
  });

  it("knows which services need a letter of engagement", () => {
    expect(needsEngagementLetter("Trade mark")).toBe(true);
    expect(needsEngagementLetter("Logo design")).toBe(false);
  });

  it("lines up each quote's terms side by side, flagging a missing engagement letter", () => {
    const t: Terms = { id: "t1", supplierId: "a", kind: "terms", version: "1", body: "x", fileName: null, hasFile: false, createdAt: "" };
    const rows = termsSideBySide([quote("a", 1, undefined, { termsId: "t1" }), quote("b", 1)], [t], [supplier("a"), supplier("b")], "Trade mark");
    expect(rows.map((r) => [r.supplierName, r.terms?.id ?? null, r.elMissing])).toEqual([["a", "t1", true], ["b", null, true]]);
  });
});

describe("todos", () => {
  it("asks the customer to compare quotes, review milestones, answer supplier changes and sign off", () => {
    const list = todos([
      request({ id: "q", quotes: [quote("a", 1), quote("b", 2)] }),
      request({
        id: "u", status: "underway", finishDate: "2027-01-01",
        milestones: [milestone("m1", "submitted")],
        changes: [{ id: "c", raisedBy: "supplier", description: "x", newPrice: null, newFinish: null, status: "pending", raisedAt: "", respondedAt: null }],
      }),
      request({ id: "s", status: "underway", finishDate: "2027-01-01", milestones: [milestone("m2", "accepted")] }),
    ], "2026-12-05");
    expect(list.map((t) => [t.requestId, t.text])).toEqual([
      ["q", "Compare 2 quotes"],
      ["u", "Change request from the supplier: your decision needed"],
      ["u", "1 milestone ready for review"],
      ["s", "All milestones accepted: sign off and rate"],
    ]);
  });
});

describe("rankSuppliers", () => {
  it("only returns approved suppliers that offer the service", () => {
    const list = [supplier("a"), supplier("b", { approved: false }), supplier("c", { categories: ["Logo design"] })];
    expect(rankSuppliers("SEO", list).map((m) => m.supplierId)).toEqual(["a"]);
  });

  it("leaves out suppliers who can't take new work for the service (compliance)", () => {
    const list = [supplier("a"), supplier("b", { matchable: [] })];
    expect(rankSuppliers("SEO", list).map((m) => m.supplierId)).toEqual(["a"]);
  });
});
