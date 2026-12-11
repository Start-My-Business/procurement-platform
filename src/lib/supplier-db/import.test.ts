import { describe, expect, it } from "vitest";
import type { SupplierServiceRow } from "./domain";
import {
  countKinds,
  fileKind,
  findColumns,
  guessColumns,
  hasPrices,
  normaliseName,
  parseCurrency,
  parsePrice,
  planImport,
  rowsFromTable,
  storageName,
  tidyRow,
  toSave,
  type ImportedService,
} from "./import";

const row = (o: Partial<SupplierServiceRow>): SupplierServiceRow => ({
  id: "r1", supplierId: "s1", supplierName: "Rankwise", approved: true, email: "hello@rankwise.example", phone: null,
  serviceName: "SEO audit", serviceType: "SEO", description: null, price: 800, currency: "GBP", timeline: null,
  markupPct: 30, customerPrice: 1040, source: "file_import", sourceRef: "a.csv", packageId: null,
  updatedAt: "2026-12-11T10:00:00.123456+00:00", updatedVia: "import", updatedBy: null, ...o,
});
const imported = (o: Partial<ImportedService>): ImportedService => ({
  line: 2, supplierName: "Rankwise", email: null, phone: null, serviceName: "SEO audit", serviceType: null,
  description: null, price: 800, currency: "GBP", timeline: null, unsure: [], ...o,
});

describe("which files can be read", () => {
  it("knows each kind by its extension", () => {
    expect(fileKind("Rates 2027.XLSX")).toEqual({ kind: "xlsx" });
    expect(fileKind("list.csv")).toEqual({ kind: "csv" });
    expect(fileKind("price-list.pdf")).toEqual({ kind: "pdf" });
    expect(fileKind("IMG_2041.jpeg")).toEqual({ kind: "image" });
    expect(fileKind("Re: prices.msg")).toEqual({ kind: "msg" });
    expect(fileKind("quote.eml")).toEqual({ kind: "eml" });
  });

  it("says what to do with files it can't read", () => {
    expect(fileKind("old.xls")).toEqual({ error: expect.stringMatching(/Save it as .xlsx or CSV/) });
    expect(fileKind("IMG_1.HEIC")).toEqual({ error: expect.stringMatching(/Export the photo as JPEG/) });
    expect(fileKind("thing.exe")).toEqual({ error: expect.stringMatching(/That kind of file can’t be read/) });
    expect(fileKind("no-extension")).toHaveProperty("error");
  });

  it("stores files under a safe name", () => {
    expect(storageName("Rates 2027 (final)!.xlsx")).toBe("Rates-2027-final-.xlsx");
    expect(storageName("../../etc/passwd")).toBe("etc-passwd");
    expect(storageName("???")).toBe("file");
  });
});

describe("reading prices", () => {
  it.each([
    ["£1,200", 1200, "GBP"],
    ["1200", 1200, null],
    ["€2.400,50", 2400.5, "EUR"],
    ["2,400.50 USD", 2400.5, "USD"],
    ["US$ 300", 300, "USD"],
    ["£1.5k", 1500, "GBP"],
    ["950 GBP", 950, "GBP"],
  ])("%s is %s %s", (raw, price, currency) => {
    expect(parsePrice(raw)).toEqual({ price, currency, unsure: [] });
  });

  it("reads numbers from a spreadsheet cell as they are", () => {
    expect(parsePrice(1200.456)).toEqual({ price: 1200.46, currency: null, unsure: [] });
  });

  it("flags prices that aren't a plain fixed price", () => {
    expect(parsePrice("from £500")).toEqual({ price: 500, currency: "GBP", unsure: ["The price starts from this amount"] });
    expect(parsePrice("£50 per hour")).toEqual({ price: 50, currency: "GBP", unsure: ["The price is per hour"] });
    expect(parsePrice("£450/month")).toMatchObject({ price: 450, unsure: ["The price is per month"] });
    expect(parsePrice("£400 – £600")).toMatchObject({ price: 400, unsure: ["A range up to 600: the lower price was used"] });
    expect(parsePrice("€2.400")).toMatchObject({ price: 2400, unsure: ["Read “2.400” as 2,400"] });
    expect(parsePrice("POA")).toEqual({ price: null, currency: null, unsure: ["No price given (“POA”)"] });
    expect(parsePrice("")).toEqual({ price: null, currency: null, unsure: [] });
  });

  it("reads currencies from symbols, codes and words", () => {
    expect(parseCurrency("£")).toBe("GBP");
    expect(parseCurrency("pounds sterling")).toBe("GBP");
    expect(parseCurrency("eur")).toBe("EUR");
    expect(parseCurrency("$")).toBe("USD");
    expect(parseCurrency("A$")).toBe("AUD");
    expect(parseCurrency("SEK")).toBe("SEK");
    expect(parseCurrency("cash")).toBeNull();
    expect(parseCurrency("")).toBeNull();
  });
});

describe("finding the columns of a spreadsheet", () => {
  it("finds the heading row under a title, including a currency in the heading", () => {
    const table = [
      ["Copperline Digital: price list 2027 (sample)"],
      [],
      ["Service", "Description", "Price (EUR)", "Turnaround"],
      ["SEO audit", "Full technical audit", 800, "10 working days"],
    ];
    expect(findColumns(table)).toEqual({ headerRow: 2, map: { serviceName: 0, description: 1, price: 2, timeline: 3 }, currency: "EUR" });
  });

  it("reads Name as the supplier beside a service column, and as the service on its own", () => {
    expect(findColumns([["Name", "Service", "Rate"]])?.map).toEqual({ supplierName: 0, serviceName: 1, price: 2 });
    expect(findColumns([["Name", "Price"]])?.map).toEqual({ serviceName: 0, price: 1 });
  });

  it("finds nothing in a table without a service or price column", () => {
    expect(findColumns([["Colour", "Size"], ["Red", "L"]])).toBeNull();
  });

  it("carries a supplier's name, email and phone down a grouped list, and skips blank rows", () => {
    const table = [
      ["Supplier", "Email", "Phone", "Service", "Price", "Currency", "Timeline"],
      ["Rankwise (sample)", "hello@rankwise.example", "020 7946 0000", "SEO audit", "£800", "", "10 days"],
      ["", "", "", "Monthly SEO", "450", "EUR", ""],
      [null, null, null, null, null, null, null],
      ["Inkwell Studio (sample)", "", "", "", "", "", ""],
      ["", "", "", "Logo design", "from £300", "", "1 week"],
    ];
    const { rows } = rowsFromTable(table, findColumns(table)!);
    expect(rows).toEqual([
      { line: 2, supplierName: "Rankwise (sample)", email: "hello@rankwise.example", phone: "020 7946 0000", serviceName: "SEO audit", serviceType: null, description: null, price: 800, currency: "GBP", timeline: "10 days", unsure: [] },
      { line: 3, supplierName: "Rankwise (sample)", email: "hello@rankwise.example", phone: "020 7946 0000", serviceName: "Monthly SEO", serviceType: null, description: null, price: 450, currency: "EUR", timeline: null, unsure: [] },
      { line: 6, supplierName: "Inkwell Studio (sample)", email: null, phone: null, serviceName: "Logo design", serviceType: null, description: null, price: 300, currency: "GBP", timeline: "1 week", unsure: ["The price starts from this amount"] },
    ]);
  });

  it("uses the supplier staff named for a file from one supplier", () => {
    const table = [["Service", "Price"], ["Payroll", 95]];
    expect(rowsFromTable(table, findColumns(table)!, { supplierName: "Northgate Payroll (sample)" }).rows[0].supplierName).toBe("Northgate Payroll (sample)");
  });

  it("stops at 2,000 rows and says so", () => {
    const table = [["Service", "Price"], ...Array.from({ length: 2005 }, (_, i) => [`S${i}`, i])];
    const r = rowsFromTable(table, findColumns(table)!);
    expect(r.rows).toHaveLength(2000);
    expect(r.tooMany).toBe(true);
  });
});

describe("tidying a row", () => {
  it("assumes pounds when there's a price but no currency, and says so", () => {
    expect(tidyRow(imported({ currency: null })).row).toMatchObject({ currency: "GBP", unsure: ["No currency shown, so pounds (GBP) was assumed"] });
  });

  it("works out the service type, or matches the one given to SMB's list", () => {
    expect(tidyRow(imported({ serviceName: "Monthly SEO retainer" })).row.serviceType).toBe("SEO");
    expect(tidyRow(imported({ serviceType: "seo" })).row.serviceType).toBe("SEO");
    expect(tidyRow(imported({ serviceName: "Something unusual" })).row.serviceType).toBeNull();
  });

  it("keeps the type staff chose in the preview, even Not matched", () => {
    expect(tidyRow(imported({ serviceName: "Website translation", serviceType: null, typeSet: true })).row.serviceType).toBeNull();
    expect(tidyRow(imported({ serviceName: "Website translation" })).row.serviceType).toBe("Website design & creation");
    expect(tidyRow(imported({ serviceType: "Made up", typeSet: true })).row.serviceType).toBeNull();
  });

  it("leaves out a contact detail that isn't valid, and says why", () => {
    const { row, errors } = tidyRow(imported({ email: "not an email", phone: "call me" }));
    expect(errors).toEqual([]);
    expect(row).toMatchObject({ email: null, phone: null });
    expect(row.unsure).toHaveLength(2);
  });

  it("needs a supplier name, a service name and a proper currency code", () => {
    expect(tidyRow(imported({ supplierName: " ", serviceName: null, currency: "pounds" })).errors).toEqual([
      "Give the supplier a name",
      "Name the service",
      "Use a three-letter currency code, like GBP",
    ]);
  });

  it("cuts long descriptions to fit rather than refusing them", () => {
    expect(tidyRow(imported({ description: "x".repeat(5000) })).row.description).toHaveLength(4000);
  });
});

describe("matching to the supplier table", () => {
  it("matches names whatever the case, punctuation or Ltd", () => {
    expect(normaliseName("Rankwise Ltd.")).toBe(normaliseName("RANKWISE"));
    expect(normaliseName("Smith & Co Limited")).toBe("smith and");
  });

  const table = [
    row({}),
    row({ id: "r2", serviceName: "Logo refresh", serviceType: "Logo design", price: null }),
    row({ id: "p1", supplierId: "s2", supplierName: "Brightside Studio", email: null, serviceName: "Starter logo", serviceType: "Logo design", price: 400, packageId: "pkg1", source: "self_registered" }),
  ];

  it("sorts each imported service into new supplier, new service, change or same", () => {
    const plan = planImport(
      [
        imported({ line: 2 }),
        imported({ line: 3, price: 900, timeline: "2 weeks" }),
        imported({ line: 4, serviceName: "Local SEO", price: 300 }),
        imported({ line: 5, supplierName: "Inkwell Studio (sample)", serviceName: "Logo design", price: 300 }),
      ],
      table
    );
    expect(plan.map((p) => p.kind)).toEqual(["same", "new_service", "new_service", "new_supplier"]);
    // The first row matched r1, so a second "SEO audit" in the file is a new row, not a second change to it.
    expect(plan[0]).toMatchObject({ serviceId: "r1", supplierId: "s1", tick: false });
    expect(plan[3]).toMatchObject({ supplierId: null, tick: true });
  });

  it("shows the old value beside the new one, and matches a supplier by email under another name", () => {
    const [p] = planImport([imported({ supplierName: "Rankwise Digital", email: "HELLO@rankwise.example", price: 900, currency: "GBP", timeline: "2 weeks" })], table);
    expect(p).toMatchObject({ kind: "change", serviceId: "r1", matchedSupplier: "Rankwise", stamp: "2026-12-11T10:00:00.123456+00:00", tick: true });
    expect(p.changes).toEqual([
      { field: "price", from: "800", to: "900" },
      { field: "timeline", from: null, to: "2 weeks" },
    ]);
  });

  it("matches by type when the supplier has one row of that type, and names a placeholder row", () => {
    const [p] = planImport([imported({ serviceName: "Brand logo pack", serviceType: "Logo design", price: 350 })], table);
    expect(p).toMatchObject({ kind: "change", serviceId: "r2" });
    expect(p.changes).toEqual([{ field: "price", from: null, to: "350" }]);
    const named = planImport([imported({ serviceName: "Brand logo pack", serviceType: "Logo design", price: 350 })], [row({ id: "r3", serviceName: "Logo design", serviceType: "Logo design", price: null })]);
    expect(named[0].changes).toEqual([
      { field: "serviceName", from: "Logo design", to: "Brand logo pack" },
      { field: "price", from: null, to: "350" },
    ]);
  });

  it("never blanks a value, and doesn't replace a service type with a guess", () => {
    const [p] = planImport([imported({ price: null, serviceType: "Content writing" })], [row({ description: "Full audit", timeline: "10 days" })]);
    expect(p.kind).toBe("same");
  });

  it("won't change a row that mirrors a supplier's own package (U2-1)", () => {
    const [p] = planImport([imported({ supplierName: "Brightside Studio", serviceName: "Starter logo", price: 1 })], table);
    expect(p).toMatchObject({ kind: "managed", tick: false });
  });

  it("leaves rows that need a closer look unticked, and rows with errors as Needs fixing", () => {
    const plan = planImport([imported({ supplierName: "New Co", unsure: ["The price starts from this amount"] }), imported({ serviceName: null })], table);
    expect(plan.map((p) => [p.kind, p.tick])).toEqual([["new_supplier", false], ["invalid", false]]);
    expect(countKinds(plan)).toEqual({ new_supplier: 1, new_service: 0, change: 0, same: 0, managed: 0, invalid: 1 });
  });

  it("notes a new email for an existing supplier as a change", () => {
    const [p] = planImport([imported({ serviceName: "Local SEO", email: "new@rankwise.example" })], table);
    expect(p.changes).toEqual([{ field: "email", from: "hello@rankwise.example", to: "new@rankwise.example" }]);
  });
});

describe("what gets saved", () => {
  it("turns ticked rows into adds and updates, leaving out the rest", () => {
    const plan = planImport(
      [
        imported({ price: 900 }),
        imported({ supplierName: "Inkwell Studio (sample)", email: "ink@example.test", serviceName: "Logo design", price: 300, timeline: "1 week" }),
        imported({ serviceName: "Local SEO", price: 300 }),
        imported({ supplierName: "Brightside Studio", serviceName: "Starter logo", price: 1 }),
      ],
      [row({}), row({ id: "p1", supplierId: "s2", supplierName: "Brightside Studio", email: null, serviceName: "Starter logo", packageId: "pkg1" })]
    );
    plan[2].tick = false;
    plan[3].tick = true; // can't be imported, ticked or not
    expect(toSave(plan, 30)).toEqual([
      { action: "update", service_id: "r1", stamp: "2026-12-11T10:00:00.123456+00:00", email: null, phone: null, fields: { price: 900 } },
      {
        action: "add", supplier_id: null, new_supplier: "Inkwell Studio (sample)", email: "ink@example.test", phone: null,
        service: { service_name: "Logo design", service_type: "Logo design", description: null, price: 300, currency: "GBP", timeline: "1 week", markup_pct: 30 },
      },
    ]);
  });
});

describe("columns with unusual headings, or none", () => {
  it("reads headings that contain a known word", () => {
    expect(findColumns([["Company", "Service offered", "Monthly fee (£)", "Service description"]])).toEqual({
      headerRow: 0,
      map: { supplierName: 0, serviceName: 1, price: 2, description: 3 },
      currency: "GBP",
    });
  });

  it("works out the columns from what's in them, in any order, some missing", () => {
    const table = [
      ["Who", "Cost to us", "Thing", "Notes", "Contact"],
      ["Verity Accounts (sample)", "£150", "VAT returns", "Quarterly returns filed with HMRC, including the checks", "hello@verity.example"],
      ["Verity Accounts (sample)", "from £220", "Self-assessment", "One personal tax return a year, with a call to go through it", "hello@verity.example"],
      ["Harbour Legal (sample)", "£400", "Shareholder agreement", "For two to four shareholders, with one round of changes", "team@harbour.example"],
    ];
    const cols = guessColumns(table)!;
    expect(cols.headerRow).toBe(0);
    expect(cols.map).toEqual({ price: 1, email: 4, serviceName: 2, supplierName: 0, description: 3 });
    expect(rowsFromTable(table, cols).rows.map((r) => [r.supplierName, r.serviceName, r.price])).toEqual([
      ["Verity Accounts (sample)", "VAT returns", 150],
      ["Verity Accounts (sample)", "Self-assessment", 220],
      ["Harbour Legal (sample)", "Shareholder agreement", 400],
    ]);
  });

  it("reads a table with no heading row at all", () => {
    const table = [
      ["Logo design", "£300", "1 week"],
      ["Brand guide", "£500", "2 weeks"],
    ];
    const cols = guessColumns(table)!;
    expect(cols).toEqual({ headerRow: -1, map: { price: 1, timeline: 2, serviceName: 0 }, currency: null });
    expect(rowsFromTable(table, cols).rows.map((r) => [r.serviceName, r.price, r.timeline])).toEqual([
      ["Logo design", 300, "1 week"],
      ["Brand guide", 500, "2 weeks"],
    ]);
  });

  it("doesn't take a report of codes and links for a price list", () => {
    const report = [
      ["Link type", "Source URL", "Source HTTP status code", "Target URL", "Target HTTP status code", "Anchor"],
      ["Href link", "https://example.com/a", "200", "https://example.org/b", "404", "Read more"],
      ["Href link", "https://example.com/c", "200", "https://example.org/d", "403", "Our guide"],
    ];
    expect(findColumns(report)).toBeNull();
    expect(guessColumns(report)).toBeNull();
    expect(hasPrices(report)).toBe(false);
    expect(hasPrices([["Item", "Amount"]])).toBe(true);
    expect(hasPrices([["Logo", "£300"]])).toBe(true);
  });
});
