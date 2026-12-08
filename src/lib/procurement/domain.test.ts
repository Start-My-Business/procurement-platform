import { describe, expect, it } from "vitest";
import { cleanWeights, metrics, normaliseWeights, rankSuppliers, scoreQuotes, stage, timeStatus, type ProcurementRequest, type Supplier } from "./domain";

const supplier = (id: string, over: Partial<Supplier> = {}): Supplier => ({
  id, name: id, categories: ["SEO"], quality: 4, onTimePct: 90, csat: 4, jobs: 10, typicalDays: 10,
  priceBand: "££", location: null, notes: null, regulatedBy: null, approved: true, ...over,
});

const request = (over: Partial<ProcurementRequest> = {}): ProcurementRequest => ({
  id: "r1", title: "Test", category: "SEO", need: "need", budget: null, neededBy: null,
  scope: { summary: "", deliverables: ["a"], acceptance: [], assumptions: [], questions: [] },
  weights: { time: 25, cost: 35, quality: 25, satisfaction: 15 }, status: "quotes", quoteDeadline: null, message: null,
  awardedTo: null, awardedPrice: null, startDate: null, finishDate: null, awardedAt: null, completedAt: null, rating: null,
  createdAt: "2026-12-01T00:00:00Z", invites: [], quotes: [], milestones: [], ...over,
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
    const r = request({
      quotes: [
        { supplierId: "a", price: 1000, startDate: "2026-12-01", finishDate: "2026-12-11", notes: null },
        { supplierId: "b", price: 500, startDate: "2026-12-01", finishDate: "2026-12-11", notes: null },
      ],
    });
    const [first, second] = scoreQuotes(r, suppliers);
    expect(second.scores.cost).toBe(50);
    expect(first.scores.cost === 100 || second.scores.cost === 100).toBe(true);
    expect(first.total).toBeGreaterThanOrEqual(second.total);
  });

  it("takes 10 time points per day past the needed-by date", () => {
    const r = request({
      neededBy: "2026-12-10",
      quotes: [{ supplierId: "a", price: 100, startDate: "2026-12-01", finishDate: "2026-12-13", notes: null }],
    });
    expect(scoreQuotes(r, suppliers)[0].scores.time).toBe(70);
  });

  it("returns nothing when there are no quotes", () => {
    expect(scoreQuotes(request(), suppliers)).toEqual([]);
  });
});

describe("status", () => {
  it("reports quotes in", () => {
    expect(stage(request({ quotes: [{ supplierId: "a", price: 1, startDate: "2026-12-01", finishDate: "2026-12-02", notes: null }] })).label).toBe("1 quote in");
  });
  it("flags overdue work", () => {
    expect(timeStatus(request({ status: "underway", finishDate: "2026-12-01" }), "2026-12-05")).toEqual({ label: "Overdue", tone: "bad" });
  });
  it("summarises spend against budget", () => {
    const m = metrics([request({ status: "underway", budget: 1000, awardedPrice: 800, finishDate: "2027-01-01" })], "2026-12-05");
    expect(m).toMatchObject({ live: 1, onTime: 1, awarded: 800, budgetDelta: 200 });
  });
});

describe("rankSuppliers", () => {
  it("only returns approved suppliers that offer the service", () => {
    const list = [supplier("a"), supplier("b", { approved: false }), supplier("c", { categories: ["Logo design"] })];
    expect(rankSuppliers("SEO", list).map((m) => m.supplierId)).toEqual(["a"]);
  });
});
