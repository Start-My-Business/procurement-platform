import { describe, expect, it } from "vitest";
import {
  changedFields,
  comingSoonNote,
  describeEvent,
  homeFor,
  parseSignupType,
  parseStage,
  pickMembership,
  safeNext,
  startFor,
  type Membership,
} from "./domain";

describe("front door", () => {
  it("accepts only the two answers", () => {
    expect(parseStage("new")).toBe("new");
    expect(parseStage("trading")).toBe("trading");
    expect(parseStage("smb")).toBeNull();
    expect(parseStage(undefined)).toBeNull();
  });

  it("sends both answers to procurement until their routes are built", () => {
    const none = { startupToolkit: false, healthAudit: false };
    expect(startFor("new", none)).toBe("/procurement?start=new");
    expect(startFor("trading", none)).toBe("/procurement?start=trading");
  });

  it("sends new businesses to the toolkit and trading ones to the audit once built", () => {
    const all = { startupToolkit: true, healthAudit: true };
    expect(startFor("new", all)).toBe("/toolkit");
    expect(startFor("trading", all)).toBe("/health-audit");
  });

  it("explains which route is coming, and stops once it's live", () => {
    expect(comingSoonNote("new", { startupToolkit: false, healthAudit: true })).toMatch(/Startup Toolkit is coming soon/);
    expect(comingSoonNote("new")).toBeNull(); // live since Phase 4
    expect(comingSoonNote("trading", { startupToolkit: false, healthAudit: false })).toMatch(/Business Health Audit is coming soon/);
    expect(comingSoonNote("trading")).toBeNull(); // live since Phase 3
    expect(comingSoonNote("trading", { startupToolkit: false, healthAudit: true })).toBeNull();
    expect(comingSoonNote(undefined)).toBeNull();
  });
});

describe("portals", () => {
  it("lands each organisation type in its own portal", () => {
    expect(homeFor("customer", "trading")).toBe("/procurement");
    expect(homeFor("supplier", null)).toBe("/supplier");
    expect(homeFor("smb", null)).toBe("/staff");
  });

  it("asks customers the question first if they haven't answered", () => {
    expect(homeFor("customer", null)).toBe("/welcome");
  });

  const ms: Membership[] = [
    { orgId: "c", orgName: "Own business", orgType: "customer", role: "owner" },
    { orgId: "s", orgName: "Start My Business", orgType: "smb", role: "member" },
  ];

  it("acts as staff by default, or as the organisation last chosen", () => {
    expect(pickMembership(ms)?.orgId).toBe("s");
    expect(pickMembership(ms, "c")?.orgId).toBe("c");
    expect(pickMembership(ms, "someone-elses")?.orgId).toBe("s");
    expect(pickMembership([])).toBeNull();
  });

  it("only lets people sign up as a customer or a supplier", () => {
    expect(parseSignupType("supplier")).toBe("supplier");
    expect(parseSignupType("smb")).toBe("customer");
    expect(parseSignupType("practice")).toBe("customer");
  });

  it("only follows same-site links after sign-in", () => {
    expect(safeNext("/supplier")).toBe("/supplier");
    expect(safeNext("https://evil.example")).toBe("/home");
    expect(safeNext("//evil.example")).toBe("/home");
    expect(safeNext("/\\evil.example")).toBe("/home");
    expect(safeNext(null)).toBe("/home");
  });
});

describe("event log", () => {
  it("lists the fields that changed, ignoring bookkeeping columns", () => {
    expect(changedFields({ a: 1, b: [1], updated_at: "x" }, { a: 1, b: [2], updated_at: "y" })).toEqual(["b"]);
    expect(changedFields(null, { a: 1 })).toEqual([]);
  });

  it("describes events in plain English", () => {
    expect(
      describeEvent({ entityType: "customer_profiles", action: "update", before: { business_stage: null }, after: { business_stage: "new" } })
    ).toBe("Business profile changed: business stage");
    expect(describeEvent({ entityType: "suppliers", action: "insert", before: null, after: {} })).toBe("Supplier panel entry created");
    expect(describeEvent({ entityType: "email", action: "sent", before: null, after: null })).toBe("Email sent");
  });
});

describe("ordering without an account", () => {
  it("asks for contact details, then comes back to the same page", async () => {
    const { orderDetailsHref } = await import("./domain");
    expect(orderDetailsHref("/toolkit?stage=formation")).toBe("/login?order=1&next=%2Ftoolkit%3Fstage%3Dformation");
    expect(orderDetailsHref("https://evil.example/")).toBe("/login?order=1&next=%2Fhome");
  });
});
