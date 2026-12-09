import { describe, expect, it } from "vitest";
import { CATEGORIES } from "@/lib/procurement/domain";
import {
  carryOver,
  companyChecks,
  contractChecks,
  financialChecks,
  findingsFrom,
  headsUp,
  healthStatus,
  noticeDeadline,
  normaliseCompanyNumber,
  planBuckets,
  quickWins,
  scorePillars,
  spendChecks,
  templateHeadline,
  websiteChecks,
  type Check,
  type CompanyRecord,
  type HtmlFacts,
  type WebsiteResult,
} from "./domain";
import { SOURCE_COUNT, sourceResults } from "./sources";

const TODAY = "2026-12-09";
const company = (over: Partial<CompanyRecord> = {}): CompanyRecord => ({
  source: "companies_house", name: "Acme Widgets Ltd", number: "01234567", jurisdiction: "UK (Companies House)", type: "ltd", status: "active",
  incorporated: "2019-03-01", address: "1 High St, Leeds", sicCodes: ["62012"], directors: ["A Person"], pscCount: 1,
  accounts: { lastMadeUpTo: "2025-12-31", nextDue: "2027-09-30", overdue: false, type: "micro-entity" },
  confirmation: { lastMadeUpTo: "2026-03-01", nextDue: "2027-03-15", overdue: false },
  outstandingCharges: 0, insolvencyHistory: false, lastShareAllotment: null, ...over,
});
const html = (over: Partial<HtmlFacts> = {}): HtmlFacts => ({
  title: "Acme Widgets", metaDescription: true, viewport: true, structuredData: true, privacyLink: true, cookieBanner: null, trackers: [],
  companyNumberShown: true, registeredOfficeShown: true, form: true, chatOrBooking: "Calendly", ...over,
});
const site = (over: Partial<WebsiteResult> = {}): WebsiteResult => ({
  url: "https://acme.example", error: null, https: true, certDaysLeft: 200, hsts: true, html: html(), dns: { mx: true, spf: "v=spf1 -all", dmarc: "v=DMARC1; p=reject" }, ...over,
});
const byId = (cs: Check[], id: string) => cs.find((c) => c.id === id);

describe("company numbers", () => {
  it("pads digits and accepts prefixed numbers", () => {
    expect(normaliseCompanyNumber("1234567")).toBe("01234567");
    expect(normaliseCompanyNumber("sc 123456")).toBe("SC123456");
    expect(normaliseCompanyNumber("12-34")).toBeNull();
  });
});

describe("Companies House checks", () => {
  it("a company in good order is all green", () => {
    const cs = companyChecks(company(), TODAY);
    expect(cs.filter((c) => c.status !== "green").map((c) => c.id)).toEqual([]);
    expect(findingsFrom(cs)).toEqual([]);
  });
  it("accounts due within 60 days are amber, overdue are red, with the documented penalty", () => {
    const soon = byId(companyChecks(company({ accounts: { lastMadeUpTo: null, nextDue: "2027-01-20", overdue: false, type: null } }), TODAY), "ch_accounts")!;
    expect(soon.status).toBe("amber");
    expect(soon.finding).toMatchObject({ severity: "medium", timeline: "Now", category: "Bookkeeping & accounting" });
    const late = byId(companyChecks(company({ accounts: { lastMadeUpTo: null, nextDue: "2026-11-30", overdue: true, type: null } }), TODAY), "ch_accounts")!;
    expect(late.status).toBe("red");
    expect(late.finding?.value).toMatch(/£150 to £1,500/);
  });
  it("flags heads-up items for the confirm screen", () => {
    expect(headsUp(company({ confirmation: { lastMadeUpTo: null, nextDue: "2026-12-20", overdue: false }, outstandingCharges: 2 }), TODAY)).toEqual([
      "Confirmation statement due in 11 days",
      "2 registered charges at Companies House",
    ]);
  });
  it("hand-entered companies (no live registry) produce no registry checks", () => {
    expect(companyChecks(company({ source: "manual" }), TODAY)).toEqual([]);
  });
  it("sample data is marked as sample", () => {
    expect(companyChecks(company({ source: "sample" }), TODAY).every((c) => c.sample)).toBe(true);
  });
  it("a young company gets an SEIS signal", () => {
    expect(byId(companyChecks(company({ incorporated: "2025-06-01" }), TODAY), "ch_seis")?.status).toBe("amber");
  });
});

describe("website checks", () => {
  it("a well set-up site is all green", () => {
    const cs = websiteChecks(site(), company());
    expect(cs.filter((c) => c.status !== "green").map((c) => c.id)).toEqual([]);
  });
  it("no SPF or DMARC is red; DMARC p=none is amber", () => {
    expect(byId(websiteChecks(site({ dns: { mx: true, spf: null, dmarc: null } }), company()), "web_spf")?.status).toBe("red");
    expect(byId(websiteChecks(site({ dns: { mx: true, spf: "v=spf1", dmarc: "v=DMARC1; p=none" } }), company()), "web_dmarc")?.status).toBe("amber");
  });
  it("tracking scripts without a consent tool are a GDPR finding", () => {
    const c = byId(websiteChecks(site({ html: html({ trackers: ["Google Analytics"] }) }), company()), "web_cookies")!;
    expect(c.status).toBe("red");
    expect(c.finding).toMatchObject({ type: "compliance", severity: "high" });
    expect(byId(websiteChecks(site({ html: html({ trackers: ["Google Analytics"], cookieBanner: "Cookiebot" }) }), company()), "web_cookies")?.status).toBe("green");
  });
  it("missing company number on the site is red, but only for registered companies", () => {
    expect(byId(websiteChecks(site({ html: html({ companyNumberShown: false }) }), company()), "web_disclosures")?.status).toBe("red");
    expect(byId(websiteChecks(site({ html: html({ companyNumberShown: false }) }), company({ source: "manual", number: null })), "web_disclosures")).toBeUndefined();
  });
  it("an unreachable site is one red check (DNS still checked)", () => {
    const cs = websiteChecks(site({ error: "The site took too long to respond.", html: null }), company());
    expect(cs.map((c) => c.id)).toEqual(["web_spf", "web_dmarc", "web_mx", "web_reachable"]);
  });
  it("certificate expiring within 30 days is amber", () => {
    expect(byId(websiteChecks(site({ certDaysLeft: 12 }), company()), "web_https")?.status).toBe("amber");
  });
});

describe("accounts", () => {
  const fig = (periodEnd: string, o: object) => ({ periodEnd, turnover: 500_000, netProfit: 40_000, cash: 50_000, debtors: 60_000, creditors: 80_000, netAssets: 120_000, source: "typed" as const, ...o });
  it("healthy figures are green", () => {
    expect(financialChecks([fig("2025-12-31", {}), fig("2024-12-31", { netAssets: 100_000 })]).filter((c) => c.status !== "green")).toEqual([]);
  });
  it("net liabilities are red, falling net assets amber", () => {
    expect(byId(financialChecks([fig("2025-12-31", { netAssets: -5000 })]), "fin_net_assets")?.status).toBe("red");
    expect(byId(financialChecks([fig("2025-12-31", { netAssets: 90_000 }), fig("2024-12-31", {})]), "fin_net_assets")?.status).toBe("amber");
  });
  it("cash and debtors below creditors is red", () => {
    expect(byId(financialChecks([fig("2025-12-31", { cash: 10_000, debtors: 20_000, creditors: 50_000 })]), "fin_liquidity")?.status).toBe("red");
  });
  it("slow-paying customers: the cash freed is worked out from their own figures", () => {
    const c = byId(financialChecks([fig("2025-12-31", { turnover: 365_000, debtors: 90_000 })]), "fin_debtor_days")!;
    expect(c.detail).toMatch(/90 days/);
    expect(c.finding?.value).toBe("About £60,000 of cash freed up");
    expect(c.pillar).toBe("spend");
  });
  it("uses the latest period, whatever order they come in", () => {
    expect(byId(financialChecks([fig("2024-12-31", { netAssets: -1 }), fig("2025-12-31", {})]), "fin_net_assets")?.status).toBe("green");
  });
});

describe("contracts", () => {
  const review = (o: object) => ({ id: "k1", title: "Office lease", counterparty: "Landlord Ltd", renewalDate: null, autoRenews: null, noticeDays: null, changeOfControl: null, confidentiality: null, ipAssignment: null, ...o });
  it("an auto-renewal whose notice date is within 60 days is red", () => {
    const r = review({ autoRenews: true, renewalDate: "2027-03-01", noticeDays: 60 });
    expect(noticeDeadline(r)).toBe("2026-12-31");
    const c = contractChecks([r], TODAY)[0];
    expect(c.status).toBe("red");
    expect(c.finding).toMatchObject({ type: "savings", timeline: "Now" });
  });
  it("missing IP assignment is an exit risk; a clean contract is green", () => {
    expect(contractChecks([review({ ipAssignment: false })], TODAY)[0]).toMatchObject({ pillar: "exit", status: "red" });
    expect(contractChecks([review({ confidentiality: true, ipAssignment: true, changeOfControl: false })], TODAY)[0].status).toBe("green");
  });
});

describe("spend", () => {
  it("finds overlapping subscriptions and works out the saving from them", () => {
    const [c] = spendChecks([{ name: "Zoom", kind: "Video calls", monthly: 15 }, { name: "Teams", kind: "Video calls", monthly: 10 }, { name: "Xero", kind: "Accounting", monthly: 30 }], true);
    expect(c.status).toBe("amber");
    expect(c.finding?.value).toBe("About £120 a year");
    expect(c.sample).toBe(true);
  });
});

describe("scoring", () => {
  it("averages each pillar's checks and leaves pillars without data unscored", () => {
    const s = scorePillars([...companyChecks(company(), TODAY), ...websiteChecks(site({ dns: { mx: true, spf: null, dmarc: null } }), company())]);
    expect(s.pillars.find((p) => p.id === "spend")?.score).toBeNull();
    expect(s.pillars.find((p) => p.id === "governance")?.score).toBe(100);
    expect(s.coverage).toBe(5);
    expect(s.overall).toBeGreaterThan(0);
  });
  it("no checks means no score", () => {
    expect(scorePillars([])).toMatchObject({ overall: null, coverage: 0 });
    expect(healthStatus(null).label).toBe("Not scored yet");
    expect([healthStatus(80).label, healthStatus(60).label, healthStatus(20).label]).toEqual(["Good Health", "Needs Attention", "At Risk"]);
  });
});

describe("findings, quick wins and the plan", () => {
  const cs = [
    ...companyChecks(company({ accounts: { lastMadeUpTo: null, nextDue: "2027-01-10", overdue: false, type: null } }), TODAY),
    ...websiteChecks(site({ dns: { mx: true, spf: null, dmarc: null }, html: html({ privacyLink: false, structuredData: false }) }), company()),
  ];
  const fs = findingsFrom(cs);
  it("every finding names a real procurement service", () => {
    expect(fs.length).toBeGreaterThan(3);
    for (const f of fs) if (f.category) expect(CATEGORIES).toContain(f.category);
  });
  it("quick wins put high severity first", () => {
    const q = quickWins(fs, 3);
    expect(q[0].severity).toBe("high");
    expect(q.map((f) => f.severity)).toEqual([...q.map((f) => f.severity)].sort((a, b) => ["high", "medium", "low"].indexOf(a) - ["high", "medium", "low"].indexOf(b)));
  });
  it("quick wins skip findings already being dealt with", () => {
    const withStatus = fs.map((f, i) => ({ ...f, status: i === 0 ? ("in_progress" as const) : ("open" as const) }));
    expect(quickWins(withStatus, 50).length).toBe(fs.length - 1);
  });
  it("the plan groups by timeline in order", () => {
    expect(planBuckets(fs).map((b) => b.bucket)).toEqual(["Now", "30 days", "60 days"]);
  });
  it("re-running keeps progress on the same issue, but reopens one marked done that's come back", () => {
    const next = carryOver(fs, [
      { ruleId: "web_spf", status: "in_progress", requestId: "r1" },
      { ruleId: "web_dmarc", status: "done", requestId: "r2" },
    ]);
    expect(next.find((f) => f.ruleId === "web_spf")).toMatchObject({ status: "in_progress", requestId: "r1" });
    expect(next.find((f) => f.ruleId === "web_dmarc")).toMatchObject({ status: "open", requestId: null });
  });
  it("the template summary says what it's based on", () => {
    const s = scorePillars(cs);
    expect(templateHeadline("Acme", s, fs)).toMatch(/^Acme scores \d+\/100 across the \d areas we could check\./);
    expect(templateHeadline("Acme", scorePillars([]), [])).toMatch(/couldn’t score/);
  });
});

describe("sources", () => {
  it("lists all 18 and never claims to have checked what it didn't", () => {
    const r = sourceResults({ company: { source: "sample" }, website: null, websiteChecked: false });
    expect(r).toHaveLength(SOURCE_COUNT);
    expect(SOURCE_COUNT).toBe(18);
    expect(r.find((s) => s.id === "ai_visibility")?.status).toBe("planned");
    expect(r.find((s) => s.id === "ch_profile")?.status).toBe("sample");
    expect(r.find((s) => s.id === "email_security")?.status).toBe("skipped");
  });
});
