import { describe, expect, it } from "vitest";
import { SUPPLIER_CODE_VERSION } from "@/content/supplier-code-v1";
import {
  approvalProblems,
  blockers,
  canMatch,
  complianceScore,
  customerStatus,
  dueReminders,
  expiryBadge,
  isAtRisk,
  kpiTargets,
  lineFor,
  matchableCategories,
  matchesFilter,
  monitorCustomer,
  overallStatus,
  panelRow,
  panelState,
  reminderStage,
  type CodeAcceptance,
  type ComplianceDoc,
  type ComplianceProfile,
  type MonitorJob,
} from "./domain";
import { rulesForCategories, rulesForCategory, suggestTier, uncoveredCategories } from "./requirements";

const TODAY = "2026-12-08";
let n = 0;
const doc = (requirement: ComplianceDoc["requirement"], over: Partial<ComplianceDoc> = {}): ComplianceDoc => ({
  id: `d${++n}`, supplierId: "s", requirement, fileName: "x.pdf", hasFile: true, value: null, cover: null, expiresOn: null,
  status: "verified", rejectReason: null, uploadedAt: `2026-11-0${(n % 9) + 1}T10:00:00Z`, reviewedAt: "2026-11-10T10:00:00Z", ...over,
});
const code: CodeAcceptance = {
  version: SUPPLIER_CODE_VERSION, legalName: "Acme Ltd", companyNumber: null, address: "1 High St", signatoryName: "A Person",
  signatoryTitle: "Director", signature: "A Person", acceptedAt: "2026-11-01T10:00:00Z",
};
/** A logo designer with everything in order: PI £250k, GDPR policy, ICO number, the Code. */
const logoDocs = () => [
  doc("pi", { cover: 250_000, expiresOn: "2027-06-30" }),
  doc("gdpr_policy"),
  doc("ico_reg", { value: "ZA123", fileName: null, hasFile: false }),
];
const profile = (over: Partial<ComplianceProfile> = {}): ComplianceProfile => ({
  supplierId: "s", name: "Acme", categories: ["Logo design"], approved: true, tier: "standard", suspendedAt: null, suspendedReason: null,
  lastReviewedOn: null, contactEmail: null, hasAccount: true, invitedAt: null, docs: logoDocs(), code, ...over,
});

describe("requirements", () => {
  it("cover every service in the app, so none can skip compliance", () => {
    expect(uncoveredCategories()).toEqual([]);
  });

  it("merge across services: required if any service needs it, highest minimum cover", () => {
    const rules = rulesForCategories(["Logo design", "Bookkeeping & accounting"]);
    expect(rules.find((r) => r.id === "pi")).toEqual({ id: "pi", required: true, minCover: 1_000_000 });
    expect(rules.find((r) => r.id === "pl")).toEqual({ id: "pl", required: false, minCover: 1_000_000 });
    expect(rules.map((r) => r.id)).toEqual(["pi", "pl", "icaew", "gdpr_policy", "ico_reg", "modern_slavery"]);
  });

  it("per service, only that service's documents plus the universal ones", () => {
    expect(rulesForCategory("Logo design").filter((r) => r.required).map((r) => r.id)).toEqual(["pi", "gdpr_policy", "ico_reg"]);
  });

  it("suggest the highest tier of the services (prototype catTier)", () => {
    expect(suggestTier(["Logo design"])).toBe("standard");
    expect(suggestTier(["Logo design", "HR & payroll"])).toBe("high");
    expect(suggestTier(["SEO", "Trade mark"])).toBe("critical");
  });
});

describe("a document line", () => {
  const pi = { id: "pi" as const, required: true, minCover: 500_000 };

  it("is verified when in date with enough cover, and expiring within 30 days", () => {
    expect(lineFor(pi, [doc("pi", { cover: 500_000, expiresOn: "2027-12-01" })], TODAY).state).toBe("verified");
    expect(lineFor(pi, [doc("pi", { cover: 500_000, expiresOn: "2027-01-07" })], TODAY).state).toBe("expiring");
  });

  it("is expired the day after its expiry date, but still valid on the day", () => {
    expect(lineFor(pi, [doc("pi", { cover: 500_000, expiresOn: TODAY })], TODAY).state).toBe("expiring");
    expect(lineFor(pi, [doc("pi", { cover: 500_000, expiresOn: "2026-12-07" })], TODAY).state).toBe("expired");
  });

  it("flags cover below the minimum", () => {
    expect(lineFor(pi, [doc("pi", { cover: 250_000, expiresOn: "2027-12-01" })], TODAY).state).toBe("low_cover");
  });

  it("shows the newest upload when nothing valid: pending, rejected or missing", () => {
    expect(lineFor(pi, [], TODAY).state).toBe("missing");
    expect(lineFor(pi, [doc("pi", { status: "pending" })], TODAY).state).toBe("pending");
    const rejected = lineFor(pi, [doc("pi", { status: "rejected", rejectReason: "Wrong year" })], TODAY);
    expect(rejected.state).toBe("rejected");
  });

  it("keeps a valid certificate counting while its renewal waits for review", () => {
    const line = lineFor(pi, [doc("pi", { cover: 500_000, expiresOn: "2026-12-20", uploadedAt: "2025-12-01T00:00:00Z" }), doc("pi", { status: "pending", uploadedAt: "2026-12-01T00:00:00Z" })], TODAY);
    expect(line.state).toBe("expiring");
    expect(line.renewalPending).toBe(true);
  });
});

describe("matching (the Phase 2 rule)", () => {
  it("lets a fully compliant, approved supplier take work for its service", () => {
    expect(blockers(profile(), "Logo design", TODAY)).toEqual([]);
    expect(matchableCategories(profile(), TODAY)).toEqual(["Logo design"]);
  });

  it("blocks an applicant, a supplier with no tier, and a suspended supplier", () => {
    expect(canMatch(profile({ approved: false }), "Logo design", TODAY)).toBe(false);
    expect(canMatch(profile({ tier: null }), "Logo design", TODAY)).toBe(false);
    expect(blockers(profile({ suspendedAt: "2026-12-01", suspendedReason: "Complaint under review" }), "Logo design", TODAY)).toEqual([
      "Suspended by SMB: Complaint under review",
    ]);
  });

  it("blocks when the Code of Conduct isn't accepted (or an old version is)", () => {
    expect(canMatch(profile({ code: null }), "Logo design", TODAY)).toBe(false);
    expect(canMatch(profile({ code: { ...code, version: "0.9" } }), "Logo design", TODAY)).toBe(false);
  });

  it("blocks an unverified, expired or rejected required document, and says why", () => {
    const docs = (pi: Partial<ComplianceDoc>) => [doc("pi", { cover: 250_000, expiresOn: "2027-06-30", ...pi }), ...logoDocs().slice(1)];
    expect(blockers(profile({ docs: docs({ status: "pending" }) }), "Logo design", TODAY)).toEqual(["Professional Indemnity insurance: waiting for SMB to check it"]);
    expect(blockers(profile({ docs: docs({ expiresOn: "2026-11-30" }) }), "Logo design", TODAY)).toEqual(["Professional Indemnity insurance: expired on 30 Nov 2026"]);
    expect(blockers(profile({ docs: docs({ status: "rejected", rejectReason: "Illegible" }) }), "Logo design", TODAY)[0]).toMatch(/rejected \(Illegible\)/);
  });

  it("is per service: a missing document for one service doesn't stop the other", () => {
    const p = profile({ categories: ["Logo design", "IT & cyber"] });
    expect(matchableCategories(p, TODAY)).toEqual(["Logo design"]);
    expect(panelState(p, TODAY).label).toBe("Partly matchable");
  });

  it("ignores optional documents", () => {
    // Modern Slavery Statement is optional for everyone.
    expect(rulesForCategories(["Logo design"]).find((r) => r.id === "modern_slavery")?.required).toBe(false);
    expect(canMatch(profile(), "Logo design", TODAY)).toBe(true);
  });

  it("approval needs every required document for every service, and the Code", () => {
    expect(approvalProblems(profile(), TODAY)).toEqual([]);
    expect(approvalProblems(profile({ categories: ["Logo design", "IT & cyber"] }), TODAY).length).toBeGreaterThan(0);
    expect(approvalProblems(profile({ code: null }), TODAY)).toEqual(["The Supplier Code of Conduct hasn’t been accepted"]);
  });
});

describe("compliance score (prototype calcScore)", () => {
  it("is 100 when everything is verified and the Code accepted", () => {
    expect(complianceScore(profile(), TODAY)).toBe(100);
    expect(overallStatus(100)).toEqual({ label: "Compliant", tone: "good" });
  });

  it("gives half credit for pending and none for missing", () => {
    // PI 25 + GDPR 15 + ICO 15 + Code 15 = 70 points.
    const p = profile({ docs: [doc("pi", { status: "pending" }), doc("gdpr_policy")], code: null });
    expect(complianceScore(p, TODAY)).toBe(Math.round(((13 + 15) / 70) * 100));
    expect(overallStatus(40).label).toBe("Non-compliant");
    expect(overallStatus(75).label).toBe("Minor issues");
  });
});

describe("expiry badges", () => {
  it("are red within 30 days or expired, amber within 90, green after", () => {
    expect(expiryBadge("2026-12-01", TODAY)).toEqual({ label: "Expired 1 Dec 2026", tone: "bad" });
    expect(expiryBadge("2026-12-20", TODAY)).toEqual({ label: "Expires 20 Dec 2026 (12 days)", tone: "bad" });
    expect(expiryBadge("2027-02-01", TODAY)?.tone).toBe("warn");
    expect(expiryBadge("2027-12-01", TODAY)).toEqual({ label: "Valid to 1 Dec 2027", tone: "good" });
    expect(expiryBadge(null, TODAY)).toBeNull();
  });
});

describe("expiry reminders", () => {
  it("are due at 60, 30 and 14 days, and on expiry", () => {
    expect(reminderStage("2027-03-01", TODAY)).toBeNull();
    expect(reminderStage("2027-02-01", TODAY)).toBe("60");
    expect(reminderStage("2027-01-05", TODAY)).toBe("30");
    expect(reminderStage("2026-12-20", TODAY)).toBe("14");
    expect(reminderStage("2026-12-07", TODAY)).toBe("expired");
  });

  it("are sent once per stage, only the current stage, and not after a renewal is uploaded", () => {
    const pi = doc("pi", { expiresOn: "2026-12-20", uploadedAt: "2025-12-01T00:00:00Z" });
    expect(dueReminders([pi], [], TODAY)).toEqual([{ doc: pi, stage: "14" }]);
    expect(dueReminders([pi], [{ documentId: pi.id, stage: "14" }], TODAY)).toEqual([]);
    const renewal = doc("pi", { status: "pending", uploadedAt: "2026-12-05T00:00:00Z" });
    expect(dueReminders([pi, renewal], [], TODAY)).toEqual([]);
    // A rejected renewal doesn't stop the reminders.
    expect(dueReminders([pi, { ...renewal, status: "rejected" }], [], TODAY)).toHaveLength(1);
  });

  it("follow the certificate with the latest expiry", () => {
    const old = doc("pi", { expiresOn: "2026-12-01", uploadedAt: "2025-01-01T00:00:00Z" });
    const renewed = doc("pi", { expiresOn: "2027-12-01", uploadedAt: "2026-11-20T00:00:00Z" });
    expect(dueReminders([old, renewed], [], TODAY)).toEqual([]);
  });
});

describe("KPI targets (Supplier Code 10.7)", () => {
  it("compare actuals with the thresholds, and show no data as unknown", () => {
    const k = kpiTargets({ kpiTime: 92, kpiCost: null, kpiQuality: 75, csat: 4.2 });
    expect(k.map((x) => [x.key, x.pass])).toEqual([["time", true], ["cost", null], ["quality", false], ["satisfaction", true]]);
    expect(k[2].actual).toBe("75%");
  });
});

describe("customer monitoring (prototype Customers tab)", () => {
  const job = (over: Partial<MonitorJob> = {}): MonitorJob => ({
    category: "Logo design", status: "completed", customerPrice: 1150, supplierPrice: 1000, supplierId: "s1", satisfaction: 4, supplierErrors: 0,
    changeRequests: 0, lastAt: "2026-12-01T10:00:00Z", ...over,
  });

  it("adds up spend, SMB revenue and satisfaction from awarded jobs only", () => {
    const m = monitorCustomer("2026-09-01T00:00:00Z", [
      job(),
      job({ category: "SEO", customerPrice: 575, supplierPrice: 500, satisfaction: 3, supplierId: "s2", supplierErrors: 1, changeRequests: 2 }),
      job({ status: "quotes", customerPrice: null, supplierPrice: null, satisfaction: null, lastAt: "2026-12-05T00:00:00Z" }),
    ]);
    expect(m).toMatchObject({ spend: 1725, smbRevenue: 225, jobs: 2, requests: 3, csat: 3.5, reworkJobs: 1, changeRequests: 2, suppliersUsed: 2, lastActive: "2026-12-05T00:00:00Z" });
    expect(m.spendByCategory).toEqual([["Logo design", 1150], ["SEO", 575]]);
  });

  it("labels Active, Quiet, Dormant and Not converted", () => {
    expect(customerStatus({ jobs: 0, lastActive: "2026-12-07" }, TODAY).label).toBe("Not converted");
    expect(customerStatus({ jobs: 1, lastActive: "2026-11-20" }, TODAY).label).toBe("Active");
    expect(customerStatus({ jobs: 1, lastActive: "2026-10-01" }, TODAY).label).toBe("Quiet");
    expect(customerStatus({ jobs: 1, lastActive: "2026-08-01" }, TODAY).label).toBe("Dormant");
  });

  it("flags customers at risk: quiet for over 60 days, or satisfaction under 3.5", () => {
    expect(isAtRisk({ jobs: 1, lastActive: "2026-09-30", csat: 5 }, TODAY)).toBe(true);
    expect(isAtRisk({ jobs: 1, lastActive: "2026-12-01", csat: 3.4 }, TODAY)).toBe(true);
    expect(isAtRisk({ jobs: 1, lastActive: "2026-12-01", csat: 4 }, TODAY)).toBe(false);
    expect(isAtRisk({ jobs: 0, lastActive: "2026-01-01", csat: null }, TODAY)).toBe(false);
  });
});

describe("staff panel dashboard", () => {
  it("summarises a compliant supplier", () => {
    const r = panelRow(profile(), TODAY);
    expect(r).toMatchObject({ score: 100, compliant: true, pending: 0, nextExpiry: "2027-06-30", problems: [] });
    expect(matchesFilter(r, "compliant")).toBe(true);
    expect(matchesFilter(r, "exp60")).toBe(false);
  });
  it("flags an expired policy, counts it as expiring and non-compliant", () => {
    const r = panelRow(profile({ docs: [doc("pi", { cover: 250_000, expiresOn: "2026-12-01" }), doc("gdpr_policy"), doc("ico_reg", { value: "Z" })] }), TODAY);
    expect(r.compliant).toBe(false);
    expect(r.daysToExpiry).toBe(-7);
    expect(matchesFilter(r, "exp30")).toBe(true);
    expect(matchesFilter(r, "noncompliant")).toBe(true);
  });
  it("counts uploads waiting for review", () => {
    const r = panelRow(profile({ docs: [...logoDocs(), doc("modern_slavery", { status: "pending" })] }), TODAY);
    expect(r.pending).toBe(1);
    expect(r.compliant).toBe(true);
    expect(matchesFilter(r, "pending")).toBe(true);
  });
  it("treats a policy expiring in 45 days as within 60 but not 30", () => {
    const r = panelRow(profile({ docs: [doc("pi", { cover: 250_000, expiresOn: "2027-01-22" }), doc("gdpr_policy"), doc("ico_reg", { value: "Z" })] }), TODAY);
    expect(r.daysToExpiry).toBe(45);
    expect(matchesFilter(r, "exp30")).toBe(false);
    expect(matchesFilter(r, "exp60")).toBe(true);
  });
});
