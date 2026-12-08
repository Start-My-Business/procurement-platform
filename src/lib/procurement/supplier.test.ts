import { describe, expect, it } from "vitest";
import { quotesNeeded, rfqBadge, supplierAlerts, type SupplierJob, type SupplierWork } from "./supplier";

const work = (over: Partial<SupplierWork> = {}): SupplierWork => ({
  id: "w", title: "Logo", category: "Logo design", scopeType: "custom", base: null, neededBy: null, quoteDeadline: "2026-12-10",
  message: null, createdAt: "2026-12-01T00:00:00Z", status: "quotes", invite: { status: "Invited", respondedAt: null }, quote: null, job: null,
  scope: { summary: "", deliverables: ["a"], acceptance: [], assumptions: [], questions: [] }, ...over,
});
const job = (over: Partial<SupplierJob> = {}): SupplierJob => ({
  customerName: "Alpha", supplierPrice: 500, baselineSupplierPrice: 500, markupPct: 15, customerPrice: 575, startDate: "2026-12-01",
  finishDate: "2026-12-20", baselineFinishDate: "2026-12-20", awardedAt: "", completedAt: null, rating: null, milestones: [], returns: [],
  changes: [], termsAcceptance: null, ...over,
});

describe("supplier portal", () => {
  it("labels each RFQ by what the supplier needs to do", () => {
    expect(rfqBadge(work())).toEqual({ label: "Response needed", tone: "warn" });
    expect(rfqBadge(work({ invite: { status: "Declined", respondedAt: "x" } })).label).toBe("Declined");
    expect(rfqBadge(work({ status: "not_selected" })).label).toBe("Not selected");
    expect(rfqBadge(work({ status: "underway", scopeType: "standard", job: job() })).label).toBe("Pre-agreed order");
  });

  it("counts only open, unanswered RFQs as quotes needed", () => {
    const list = [work({ id: "a" }), work({ id: "b", invite: { status: "Declined", respondedAt: "x" } }), work({ id: "c", status: "cancelled" })];
    expect(quotesNeeded(list).map((w) => w.id)).toEqual(["a"]);
  });

  it("raises alerts for quotes, overdue jobs, client changes, returns and missing terms", () => {
    const alerts = supplierAlerts(
      [
        work({ id: "q", quoteDeadline: "2026-12-09" }),
        work({
          id: "j", status: "underway", invite: null,
          job: job({
            finishDate: "2026-12-07",
            changes: [{ id: "c", raisedBy: "customer", description: "x", newPrice: null, newFinish: null, status: "pending", raisedAt: "", respondedAt: null }],
            milestones: [{ id: "m", position: 0, label: "a", status: "returned", note: null, submittedAt: null, acceptedAt: null }],
          }),
        }),
      ],
      { approved: true },
      false,
      "2026-12-08"
    );
    expect(alerts.map((a) => [a.tone, a.text])).toEqual([
      ["bad", "1 quote request waiting for your response (1 day to the nearest deadline)"],
      ["bad", "Overdue: “Logo”. The finish date was 7 Dec 2026."],
      ["warn", "Client change request on “Logo”: your decision needed"],
      ["warn", "1 milestone returned on “Logo”"],
      ["warn", "Terms of business not yet added. Customers see a warning on your quotes."],
    ]);
  });
});
