import { readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { emailText } from "./email-text";
import { findColumns, rowsFromTable, type FileKind } from "./import";
import { supplierFromTop, tableFromLayout } from "./layout-table";
import { csvSeparator, decode, readFile } from "./read-file";

const sample = (name: string) => readFileSync(join(process.cwd(), "src/lib/supplier-db/samples", name));
const tableRows = async (kind: FileKind, name: string) => {
  const r = await readFile(kind, sample(name));
  if (r.kind !== "table") throw new Error(`expected a table, got ${r.kind}`);
  return r.sheets.flatMap((s) => rowsFromTable(s.rows, findColumns(s.rows)!).rows);
};

describe("reading each kind of file", () => {
  it("reads the sample CSV: seven services, the supplier carried down a group", async () => {
    const rows = await tableRows("csv", "price-list-sample.csv");
    expect(rows.map((r) => [r.supplierName, r.serviceName, r.price, r.currency])).toEqual([
      ["Rankwise SEO", "Technical SEO audit", 650, "GBP"],
      ["Rankwise SEO", "Monthly SEO", 450, "GBP"],
      ["Pixel & Post", "Five-page website", 2500, "GBP"],
      ["Copperline Digital (sample)", "SEO audit and monthly SEO", 850, "GBP"],
      ["Inkwell Studio (sample)", "Logo design", 300, "GBP"],
      ["Inkwell Studio (sample)", "Brand guidelines", null, null],
      ["Harbourview Translations (sample)", "Website translation", 90, "EUR"],
    ]);
    expect(rows[1].unsure).toEqual(["The price starts from this amount"]);
    expect(rows[5].unsure).toEqual(["No price given (“POA”)"]);
  });

  it("reads the sample Excel file under its title row, with pounds from the heading", async () => {
    const rows = await tableRows("xlsx", "supplier-rates-sample.xlsx");
    expect(rows.map((r) => [r.supplierName, r.email, r.serviceName, r.price, r.currency, r.timeline])).toEqual([
      ["Brightline Bookkeeping (sample)", "team@brightline.example", "Monthly bookkeeping", 120, "GBP", "Monthly"],
      ["Brightline Bookkeeping (sample)", "team@brightline.example", "Year-end accounts", 650, "GBP", "4 weeks"],
      ["Stoneleigh Legal (sample)", "contracts@stoneleigh.example", "Shareholder agreement", 1200, "GBP", "2 weeks"],
      ["Stoneleigh Legal (sample)", "contracts@stoneleigh.example", "Website terms and privacy policy", 450, "GBP", "1 week"],
    ]);
  });

  it("reads the sample PDF's table without Claude, wrapped cells joined", async () => {
    const pdf = await readFile("pdf", sample("price-list-sample.pdf"));
    if (pdf.kind !== "pdf") throw new Error("expected a PDF");
    expect(pdf.bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-"); // still whole, for Claude
    const t = tableFromLayout(pdf.items)!;
    expect(t.table[0]).toEqual(["Service", "What's included", "Price", "Timescale"]);
    const rows = rowsFromTable(t.table, t.cols, { supplierName: supplierFromTop(t.above).supplierName }).rows;
    expect(rows.map((r) => [r.supplierName, r.serviceName, r.description, r.price, r.timeline, r.unsure])).toEqual([
      ["Meridian Web Studio (sample)", "Brochure website", "Up to six pages on WordPress, with a contact form", 1800, "4 weeks", ["The price starts from this amount"]],
      ["Meridian Web Studio (sample)", "Online shop", "Shopify set-up with up to 50 products", 3200, "6 weeks", []],
      ["Meridian Web Studio (sample)", "Website care plan", "Updates, backups and small changes", 95, "Ongoing", ["The price is per month"]],
      ["Meridian Web Studio (sample)", "Logo refresh", "Two options based on your current logo", 350, "10 working days", []],
    ]);
    expect(supplierFromTop(t.above)).toEqual({ supplierName: "Meridian Web Studio (sample)", email: "hello@meridianweb.example", phone: "0161 496 0456" });
  });

  it("turns a Word document into text", async () => {
    const doc = await readFile("docx", sample("services-sample.docx"));
    expect(doc).toEqual({ kind: "text", text: expect.stringContaining("Website copy, five pages: £750") });
  });

  it("shrinks a photo to no more than 2,000 pixels, as a JPEG", async () => {
    const img = await readFile("image", sample("price-list-photo-sample.jpg"));
    if (img.kind !== "image") throw new Error("expected an image");
    const meta = await sharp(img.bytes).metadata();
    expect(meta.format).toBe("jpeg");
    expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(2000);
  });

  it("reads a saved email's sender, subject and plain text", async () => {
    const r = await readFile("eml", sample("new-prices-sample.eml"));
    if (r.kind !== "text") throw new Error("expected text");
    expect(r.text).toContain("From: Dana Price <dana@quillpay.example>");
    expect(r.text).toContain("Subject: Our 2027 payroll prices (sample)");
    expect(r.text).toContain("charges £110 a month");
    expect(r.text).not.toContain("<p>");
  });

  it("says plainly when a file isn't what its name says", async () => {
    const junk = Buffer.from("not really a spreadsheet");
    for (const kind of ["xlsx", "pdf", "docx", "image", "msg"] as FileKind[]) {
      await expect(readFile(kind, junk)).rejects.toThrow(/couldn’t be read/);
    }
  });

  it("reads an older CSV export saved in Windows' Western encoding", async () => {
    const r = await readFile("csv", Buffer.from("Service,Price\nLogo,\xA3300\n", "latin1"));
    if (r.kind !== "table") throw new Error("expected a table");
    expect(r.sheets[0].rows[1]).toEqual(["Logo", "£300"]);
  });
});

describe("saved emails", () => {
  it("uses the HTML part when there's no plain text, without the tags", () => {
    const raw = ["From: a@b.example", "Subject: Prices", 'Content-Type: text/html; charset="utf-8"', "", "<p>SEO &pound;500</p><p>Logo &pound;300</p>"].join("\r\n");
    expect(emailText(raw)).toBe("From: a@b.example\nSubject: Prices\nDate: \n\nSEO £500\nLogo £300");
  });

  it("leaves attachments out", () => {
    const raw = [
      'Content-Type: multipart/mixed; boundary="x"', "Subject: Rates", "", "--x", "Content-Type: text/plain", "", "See attached.",
      "--x", "Content-Type: application/pdf", "Content-Disposition: attachment; filename=rates.pdf", "Content-Transfer-Encoding: base64", "", "JVBERi0=", "--x--",
    ].join("\n");
    expect(emailText(raw)).toContain("See attached.");
    expect(emailText(raw)).not.toContain("JVBERi0");
  });
});

describe("text encodings and separators", () => {
  const list = "Service\tPrice\nBrochure website\t£1,800\nLogo; two options\t£350\n";
  const utf16 = (s: string, bom: boolean) => Buffer.concat([bom ? Buffer.from([0xff, 0xfe]) : Buffer.alloc(0), Buffer.from(s, "utf16le")]);

  it("reads a tab-separated list saved as UTF-16, keeping commas and semicolons in cells", async () => {
    for (const bom of [true, false]) {
      const r = await readFile("csv", utf16(list, bom));
      if (r.kind !== "table") throw new Error("expected a table");
      expect(r.sheets[0].rows.slice(0, 3)).toEqual([["Service", "Price"], ["Brochure website", "£1,800"], ["Logo; two options", "£350"]]);
    }
  });

  it("picks the separator from the first line, and drops a UTF-8 marker", () => {
    expect(csvSeparator("a\tb,c\n")).toBe("\t");
    expect(csvSeparator("a;b;c\n1,5;2;3")).toBe(";");
    expect(csvSeparator('"Smith; Jones",b\n')).toBe(",");
    expect(decode(Buffer.from("\uFEFFService,Price", "utf8"))).toBe("Service,Price");
    expect(decode(Buffer.from([0x50, 0x72, 0x69, 0x63, 0x65, 0x20, 0xa3, 0x35]))).toBe("Price £5"); // Windows Western
  });
});
