import { describe, expect, it } from "vitest";
import { computeKpis, onTarget, type KpiInvite, type KpiJob } from "./kpi";

const NOW = new Date("2026-12-08T12:00:00Z");
const job = (onTime: boolean, quality: number, supplierErrors = 0, completedAt = "2026-11-01T00:00:00Z"): KpiJob => ({
  completedAt,
  supplierErrors,
  rating: { time: 4, cost: 4, quality, satisfaction: (4 + 4 + quality) / 3, onTime },
});
const invite = (respondedAt: string | null, quoteDeadline: string | null, quoteOnTime: boolean | null = true): KpiInvite => ({
  createdAt: "2026-10-01T00:00:00Z", quoteDeadline, respondedAt, quoteOnTime,
});

describe("computeKpis (Supplier Code section 10)", () => {
  it("is null until there's a completed job in the last 12 months", () => {
    expect(computeKpis([], [], NOW)).toBeNull();
    expect(computeKpis([job(true, 5, 0, "2025-06-01T00:00:00Z")], [], NOW)).toBeNull();
  });

  it("counts a job with a supplier-error return against quality, but not a client change", () => {
    const k = computeKpis([job(true, 5, 0), job(true, 4, 1), job(true, 5, 0), job(false, 3, 0)], [], NOW)!;
    expect(k.kpiQuality).toBe(75);
    expect(k.onTimePct).toBe(75);
    expect(k.quality).toBe(4.3);
    expect(k.jobs).toBe(4);
  });

  it("averages quote timeliness with on-time delivery for the Time KPI", () => {
    const invites = [
      invite("2026-10-02T00:00:00Z", "2026-10-05"), // on time
      invite("2026-10-09T00:00:00Z", "2026-10-05"), // late
      invite(null, "2026-10-05"), // missed
      invite(null, "2026-12-20"), // not due yet: not counted
    ];
    const k = computeKpis([job(true, 5)], invites, NOW)!;
    expect(k.kpiTime).toBe(Math.round((100 / 3 + 100) / 2));
  });

  it("uses delivery alone when no quotes were due", () => {
    expect(computeKpis([job(true, 5), job(false, 5)], [], NOW)!.kpiTime).toBe(50);
  });
});

describe("onTarget", () => {
  it("compares with the threshold, and says nothing when there's no data", () => {
    expect(onTarget(91, 90)).toBe(true);
    expect(onTarget(3.9, 4)).toBe(false);
    expect(onTarget(null, 4)).toBeNull();
  });
});
