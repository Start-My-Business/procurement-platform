import { describe, expect, it } from "vitest";
import { findColumns, rowsFromTable } from "./import";
import { supplierFromTop, tableFromLayout, tableFromText, type TextItem } from "./layout-table";

/** A line of text pieces at height y: [text, x] pairs, 5 points wide per character. */
const line = (y: number, pieces: [string, number][], page = 1): TextItem[] => pieces.map(([text, x]) => ({ text, x, y, w: text.length * 5, h: 10, page }));

describe("rebuilding a table from a PDF's text positions", () => {
  it("puts each piece under the heading it starts under, and joins wrapped text", () => {
    const t = tableFromLayout([
      ...line(700, [["Acme Print (sample)", 50]]),
      ...line(650, [["Service", 50], ["Price", 300], ["Timeline", 400]]),
      ...line(620, [["Business", 50], ["£40", 300], ["3 days", 400]]),
      ...line(608, [["cards", 50]]),
      ...line(580, [["Flyers", 50], ["£90", 300], ["5 days", 400]]),
    ])!;
    expect(t.above).toEqual(["Acme Print (sample)"]);
    expect(t.table).toEqual([
      ["Service", "Price", "Timeline"],
      ["Business cards", "£40", "3 days"],
      ["Flyers", "£90", "5 days"],
    ]);
  });

  it("keeps rows one line apart as separate rows when each is full", () => {
    const t = tableFromLayout([
      ...line(650, [["Service", 50], ["Price", 300]]),
      ...line(638, [["Logo", 50], ["£300", 300]]),
      ...line(626, [["Brand guide", 50], ["£500", 300]]),
    ])!;
    expect(t.table.slice(1)).toEqual([["Logo", "£300"], ["Brand guide", "£500"]]);
  });

  it("runs on over pages, skipping the repeated heading and anything left of the table", () => {
    const t = tableFromLayout([
      ...line(650, [["Service", 50], ["Price", 300]]),
      ...line(620, [["Logo", 50], ["£300", 300]]),
      ...line(40, [["Page 1 of 2", 20]]),
      ...line(750, [["Service", 50], ["Price", 300]], 2),
      ...line(720, [["Brand guide", 50], ["£500", 300]], 2),
    ])!;
    expect(t.table.slice(1)).toEqual([["Logo", "£300"], ["Brand guide", "£500"]]);
  });

  it("joins words a space apart into one cell", () => {
    const t = tableFromLayout([
      ...line(650, [["Service", 50], ["Price", 300]]),
      ...line(620, [["Brochure", 50], ["website", 92], ["£1,800", 300]]),
    ])!;
    expect(t.table[1]).toEqual(["Brochure website", "£1,800"]);
  });

  it("finds no table without a service and a price heading, or in a scan with no text", () => {
    expect(tableFromLayout(line(650, [["Our prices for 2027 are below", 50], ["Call us", 300]]))).toBeNull();
    expect(tableFromLayout(line(650, [["Service", 50], ["Timeline", 300]]))).toBeNull();
    expect(tableFromLayout([])).toBeNull();
  });
});

describe("a table typed into an email", () => {
  it("splits on tabs, pipes and wide gaps, and drops drawn borders", () => {
    const table = tableFromText(["Hello Dana,", "", "| Service | Price |", "|---------|-------|", "| Payroll | £110  |", "Pensions    £250", "Tax return\t£200"].join("\n"));
    const cols = findColumns(table)!;
    expect(rowsFromTable(table, cols).rows.map((r) => [r.serviceName, r.price])).toEqual([
      ["Payroll", 110],
      ["Pensions", 250],
      ["Tax return", 200],
    ]);
  });
});

describe("who a one-supplier price list is from", () => {
  it("takes the first line that isn't contact details, and the first email and phone", () => {
    expect(supplierFromTop(["hello@acme.example", "Acme Print (sample)", "Call 020 7946 0123"])).toEqual({
      supplierName: "Acme Print (sample)",
      email: "hello@acme.example",
      phone: "020 7946 0123",
    });
    expect(supplierFromTop([])).toEqual({ supplierName: null, email: null, phone: null });
  });
});
