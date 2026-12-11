import { describe, expect, it } from "vitest";
import {
  currencyAt,
  customerPrice,
  describeChange,
  describeVia,
  detectServiceType,
  filterServices,
  money,
  parseCell,
  parseQuery,
  sortServices,
  sourceText,
  type SupplierServiceRow,
} from "./domain";

const row = (o: Partial<SupplierServiceRow>): SupplierServiceRow => ({
  id: "r", supplierId: "s", supplierName: "Rankwise", approved: true, email: null, phone: null,
  serviceName: "SEO", serviceType: "SEO", description: null, price: 800, currency: "GBP", timeline: null,
  markupPct: 30, customerPrice: 1040, source: "staff", sourceRef: null, packageId: null,
  updatedAt: "2026-12-11T10:00:00Z", updatedVia: "staff", updatedBy: null, ...o,
});

describe("customer price", () => {
  it("is the price plus markup, to the nearest whole unit, like the database", () => {
    expect(customerPrice(800, 30)).toBe(1040);
    expect(customerPrice(333.33, 30)).toBe(433);
    expect(customerPrice(950, 0)).toBe(950);
  });
  it("is blank when there's no price yet", () => {
    expect(customerPrice(null, 30)).toBeNull();
  });
});

describe("money", () => {
  it("shows pounds with £ and thousands separators, and other currencies in their own", () => {
    expect(money(1200, "GBP")).toBe("£1,200");
    expect(money(1200.5, "GBP")).toBe("£1,200.50");
    expect(money(1200, "EUR")).toBe("€1,200");
    expect(money(1200, "USD")).toBe("US$1,200");
    expect(money(null, "USD")).toBe("—");
  });
});

describe("checking an edited cell", () => {
  it("reads prices as staff type them", () => {
    expect(parseCell("price", "£1,200")).toEqual({ ok: true, value: 1200 });
    expect(parseCell("price", " 950.505 ")).toEqual({ ok: true, value: 950.51 });
    expect(parseCell("price", "")).toEqual({ ok: true, value: null });
  });
  it("refuses a negative or unreadable price", () => {
    expect(parseCell("price", "-5")).toEqual({ ok: false, error: "The price can’t be negative" });
    expect(parseCell("price", "about a grand")).toEqual({ ok: false, error: "Enter a price, like 950 or 950.50" });
  });
  it("keeps the markup between 0% and 100%", () => {
    expect(parseCell("markupPct", "25%")).toEqual({ ok: true, value: 25 });
    expect(parseCell("markupPct", "120")).toMatchObject({ ok: false, error: "Enter a markup between 0% and 100%" });
    expect(parseCell("markupPct", "")).toMatchObject({ ok: false });
  });
  it("accepts any three-letter currency code, in capitals", () => {
    expect(parseCell("currency", "eur")).toEqual({ ok: true, value: "EUR" });
    expect(parseCell("currency", "pounds")).toMatchObject({ ok: false, error: "Use a three-letter currency code, like GBP" });
  });
  it("checks email and phone, and lets staff leave them blank", () => {
    expect(parseCell("email", " hello@rankwise.test ")).toEqual({ ok: true, value: "hello@rankwise.test" });
    expect(parseCell("email", "not an email")).toMatchObject({ ok: false });
    expect(parseCell("phone", "+44 (0)161 496 0000")).toEqual({ ok: true, value: "+44 (0)161 496 0000" });
    expect(parseCell("phone", "call me")).toMatchObject({ ok: false, error: "Enter a phone number, or leave it blank" });
    expect(parseCell("phone", "")).toEqual({ ok: true, value: null });
  });
  it("needs a supplier name and a service name", () => {
    expect(parseCell("supplierName", "  ")).toMatchObject({ ok: false, error: "Give the supplier a name" });
    expect(parseCell("serviceName", "")).toMatchObject({ ok: false, error: "Name the service" });
  });
  it("only accepts SMB's own services as a service type, or blank for not matched", () => {
    expect(parseCell("serviceType", "SEO")).toEqual({ ok: true, value: "SEO" });
    expect(parseCell("serviceType", "")).toEqual({ ok: true, value: null });
    expect(parseCell("serviceType", "Underwater basket weaving")).toMatchObject({ ok: false });
  });
});

describe("detecting the service type", () => {
  it.each([
    ["SEO audit and monthly SEO", "SEO"],
    ["Website development", "Website design & creation"],
    ["Monthly bookkeeping in Xero", "Bookkeeping & accounting"],
    ["Brand identity and logo", "Logo design"],
    ["iOS and Android app", "Mobile app development"],
    ["Trademark filing (UK)", "Trade mark"],
    ["Logo design", "Logo design"],
  ])("%s → %s", (text, type) => {
    expect(detectServiceType(text)).toBe(type);
  });
  it("leaves it blank when nothing fits", () => {
    expect(detectServiceType("Pallet storage")).toBeNull();
    expect(detectServiceType("")).toBeNull();
  });
});

describe("filters and sorting", () => {
  const rows = [
    row({ id: "a", supplierName: "Rankwise", serviceName: "SEO audit", price: 800, source: "email", sourceRef: "info@uci-ltd.com", updatedAt: "2026-12-10T09:00:00Z" }),
    row({ id: "b", supplierName: "Pixel & Post", serviceName: "Website", serviceType: "Website design & creation", price: 2200, source: "self_registered", updatedAt: "2026-12-11T09:00:00Z" }),
    row({ id: "c", supplierName: "Clearmark", serviceName: "Filing", serviceType: null, price: null, source: "file_import", sourceRef: "rates.xlsx", updatedAt: "2026-12-09T09:00:00Z" }),
  ];
  it("filters by source, service type (or none yet) and search words", () => {
    expect(filterServices(rows, { q: "", source: "email", type: null }).map((r) => r.id)).toEqual(["a"]);
    expect(filterServices(rows, { q: "", source: null, type: "none" }).map((r) => r.id)).toEqual(["c"]);
    expect(filterServices(rows, { q: "pixel web", source: null, type: null }).map((r) => r.id)).toEqual(["b"]);
    expect(filterServices(rows, { q: "rates.xlsx", source: null, type: null }).map((r) => r.id)).toEqual(["c"]);
  });
  it("sorts by any column, newest first by default, with blanks last either way", () => {
    expect(sortServices(rows, "updated", "desc").map((r) => r.id)).toEqual(["b", "a", "c"]);
    expect(sortServices(rows, "price", "asc").map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(sortServices(rows, "price", "desc").map((r) => r.id)).toEqual(["b", "a", "c"]);
    expect(sortServices(rows, "supplier", "asc").map((r) => r.id)).toEqual(["c", "b", "a"]);
  });
  it("reads filters from the address and ignores anything unexpected", () => {
    expect(parseQuery({ source: "email", type: "SEO", sort: "price" })).toEqual({ q: "", source: "email", type: "SEO", sort: "price", dir: "asc" });
    expect(parseQuery({ source: "hack", type: "Nope", sort: "drop table", dir: "sideways" })).toEqual({ q: "", source: null, type: null, sort: "updated", dir: "desc" });
  });
});

describe("history wording", () => {
  it("says what changed, in the row's currency", () => {
    expect(describeChange({ field: "price", oldValue: "800.00", newValue: "900.00" })).toBe("Price changed from £800 to £900");
    expect(describeChange({ field: "price", oldValue: "800.00", newValue: "900.00" }, "EUR")).toBe("Price changed from €800 to €900");
    expect(describeChange({ field: "markup_pct", oldValue: "30.00", newValue: "25.00" })).toBe("Markup changed from 30% to 25%");
    expect(describeChange({ field: "phone", oldValue: null, newValue: "0161 496 0000" })).toBe("Phone set to 0161 496 0000");
    expect(describeChange({ field: "timeline", oldValue: "10 days", newValue: null })).toBe("Timeline cleared (was 10 days)");
    expect(describeChange({ field: "created", oldValue: null, newValue: "SEO" })).toBe("Added");
  });
  it("shows each price in the currency the row had at the time", () => {
    const h = [
      { id: "3", field: "price", oldValue: "900.00" },
      { id: "2", field: "currency", oldValue: "GBP" },
      { id: "1", field: "price", oldValue: "800.00" },
    ];
    const at = currencyAt(h, "EUR");
    expect([at.get("3"), at.get("2"), at.get("1")]).toEqual(["EUR", "EUR", "GBP"]);
    expect(describeChange({ field: "price", oldValue: "800.00", newValue: "900.00" }, at.get("1"))).toBe("Price changed from £800 to £900");
  });
  it("says how the change was made", () => {
    expect(describeVia({ via: "staff", changedBy: "Diane", sourceRef: null })).toBe("by Diane (staff)");
    expect(describeVia({ via: "import", changedBy: null, sourceRef: "rates.xlsx" })).toBe("from a file import: rates.xlsx");
    expect(describeVia({ via: "email", changedBy: null, sourceRef: "info@uci-ltd.com" })).toBe("from email: info@uci-ltd.com");
    expect(describeVia({ via: "supplier", changedBy: null, sourceRef: null })).toBe("by the supplier");
  });
  it("labels the source with its file or mailbox", () => {
    expect(sourceText({ source: "file_import", sourceRef: "rates.xlsx" })).toBe("File import: rates.xlsx");
    expect(sourceText({ source: "self_registered", sourceRef: null })).toBe("Self-registered");
  });
});
