// Importing suppliers from a file (docs/UPDATE_SUPPLIERS.md, stage U2). Pure rules only:
// which files can be read, finding the columns of a spreadsheet, reading prices like "£1,200" or
// "from €2.400", matching each imported service to the supplier table, and grouping the preview.
// Reading the file itself is in read-file.ts and Claude's part is in ai.ts. Nothing is saved
// until staff confirm; the database re-checks everything (staff_import_supplier_rows).
import { CATEGORIES } from "@/lib/procurement/domain";
import { CURRENCIES, detectServiceType, parseCell, type EditableField, type SupplierServiceRow } from "./domain";

// ---------- limits ----------
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** Rows read from a CSV or Excel file. */
export const RULES_MAX_ROWS = 2000;
/** Services Claude reads from one PDF, document, photo or email (docs/DECISIONS.md U2-3). */
export const AI_MAX_ROWS = 200;

// ---------- which files ----------
export type FileKind = "csv" | "xlsx" | "pdf" | "docx" | "image" | "eml" | "msg" | "text";
export const FILE_KIND_LABEL: Record<FileKind, string> = {
  csv: "CSV",
  xlsx: "Excel",
  pdf: "PDF",
  docx: "Word",
  image: "Photo or scan",
  eml: "Email",
  msg: "Outlook email",
  text: "Text",
};
/** For the file picker. */
export const ACCEPT = ".csv,.tsv,.txt,.xlsx,.pdf,.docx,.jpg,.jpeg,.png,.webp,.gif,.eml,.msg";

const EXT: Record<string, FileKind> = {
  csv: "csv", tsv: "csv", txt: "text", xlsx: "xlsx", xlsm: "xlsx", pdf: "pdf", docx: "docx",
  jpg: "image", jpeg: "image", png: "image", webp: "image", gif: "image", eml: "eml", msg: "msg",
};
const NOT_READABLE: Record<string, string> = {
  xls: "Old Excel files (.xls) can’t be read. Save it as .xlsx or CSV and try again.",
  doc: "Old Word files (.doc) can’t be read. Save it as .docx or PDF and try again.",
  heic: "iPhone photos (.heic) can’t be read. Export the photo as JPEG and try again.",
  heif: "iPhone photos (.heif) can’t be read. Export the photo as JPEG and try again.",
  numbers: "Numbers files can’t be read. Export it as Excel or CSV and try again.",
  pages: "Pages files can’t be read. Export it as PDF or Word and try again.",
  zip: "Zip files can’t be read. Unzip it and import the files one at a time.",
};

/** What kind of file this is, from its name, or why it can't be read. */
export function fileKind(name: string): { kind: FileKind } | { error: string } {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  if (EXT[ext]) return { kind: EXT[ext] };
  return { error: NOT_READABLE[ext] ?? "That kind of file can’t be read. Use Excel, CSV, PDF, Word, a photo (JPEG or PNG) or a saved email." };
}

/** Whether reading this kind of file needs Claude. CSV and Excel can be read by rules. */

/** A safe storage name: letters, digits, dots, dashes and underscores only. */
export function storageName(name: string): string {
  const base = name.normalize("NFKD").replace(/[^\w.-]+/g, "-").replace(/-+/g, "-").replace(/^[-.]+|[-.]+$/g, "");
  return (base || "file").slice(-120);
}

// ---------- an imported service ----------
export const IMPORT_FIELDS = ["supplierName", "email", "phone", "serviceName", "serviceType", "description", "price", "currency", "timeline"] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

export type ImportedService = {
  /** Where it was found: the spreadsheet row number, or the order Claude listed it in. */
  line: number;
  supplierName: string | null;
  email: string | null;
  phone: string | null;
  serviceName: string | null;
  serviceType: string | null;
  description: string | null;
  price: number | null;
  currency: string | null;
  timeline: string | null;
  /** Why this row needs a closer look, in plain words. Shown in the preview. */
  unsure: string[];
  /** Staff chose the service type in the preview (including "Not matched"), so it isn't guessed again. */
  typeSet?: boolean;
};

// ---------- prices and currencies ----------
const SYMBOLS: [RegExp, string][] = [
  [/£|\bgbp\b|\bpounds?\b|\bsterling\b|\bstg\b/i, "GBP"],
  [/€|\beur\b|\beuros?\b/i, "EUR"],
  [/us\$|\busd\b|\bus dollars?\b/i, "USD"],
  [/a\$|\baud\b/i, "AUD"],
  [/c\$|\bcad\b/i, "CAD"],
  [/₹|\binr\b|\brupees?\b/i, "INR"],
  [/\bpkr\b/i, "PKR"],
  [/¥|\bjpy\b/i, "JPY"],
  [/\baed\b|\bdirhams?\b/i, "AED"],
  [/\bchf\b|\bswiss francs?\b/i, "CHF"],
];

/**
 * A currency code from "£", "GBP", "pounds", "€", "US$" and so on. "$" on its own is read as US
 * dollars. Any other three-letter code counts only when it is the whole cell (a currency column).
 */
export function parseCurrency(raw: string | null | undefined, wholeCell = true): string | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  for (const [re, code] of SYMBOLS) if (re.test(s)) return code;
  if (/\$/.test(s) || /\bdollars?\b/i.test(s)) return "USD";
  const code = s.match(/\b([A-Za-z]{3})\b/)?.[1]?.toUpperCase();
  return code && (CURRENCIES.includes(code) || (wholeCell && /^[A-Za-z]{3}$/.test(s) && !/^(poa|tbc|tba)$/i.test(s))) ? code : null;
}

const PER = /(?:\bper\b|\/|\ba\b|\ban\b)\s*(hour|hr|h|day|week|wk|month|mo|year|yr|annum|page|word|user|seat|post|item)\b|\b(hourly|daily|weekly|monthly|annually|yearly|pcm|p\/h|p\.?a\.?)\b/i;
const PER_WORD: Record<string, string> = {
  h: "hour", hr: "hour", hourly: "hour", "p/h": "hour", day: "day", daily: "day", week: "week", wk: "week", weekly: "week",
  mo: "month", monthly: "month", pcm: "month", yr: "year", annum: "year", annually: "year", yearly: "year", "p.a.": "year", pa: "year", "p.a": "year",
};

/** One amount: "1,200", "1.200,50", "2.400" (read as 2,400), "1.5k". */
function readAmount(token: string): { n: number; note: string | null } | null {
  const t = token.replace(/\s/g, "");
  const k = /k$/i.test(t);
  let s = t.replace(/k$/i, "");
  let note: string | null = null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) {
    // Both: whichever comes last is the decimal point.
    s = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma >= 0) {
    s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, "") : /,\d{1,2}$/.test(s) ? s.replace(",", ".") : s.replace(/,/g, "");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    note = `Read “${token}” as ${s.replace(/\./g, ",")}`;
    s = s.replace(/\./g, "");
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return { n: Math.round((k ? n * 1000 : n) * 100) / 100, note };
}

export type ParsedPrice = { price: number | null; currency: string | null; unsure: string[] };

/**
 * A price as written in a file. Anything that isn't a plain fixed price is read as well as it can
 * be and flagged for staff to check: "from £500", "£50 per hour", "£400–£600", "POA".
 */
export function parsePrice(raw: string | number | null | undefined): ParsedPrice {
  if (raw == null) return { price: null, currency: null, unsure: [] };
  if (typeof raw === "number") return Number.isFinite(raw) && raw >= 0 ? { price: Math.round(raw * 100) / 100, currency: null, unsure: [] } : { price: null, currency: null, unsure: [] };
  const s = raw.trim();
  if (!s || /^[-–—]+$/.test(s)) return { price: null, currency: null, unsure: [] };
  const currency = parseCurrency(s, false);
  const unsure: string[] = [];
  if (/\b(poa|tbc|tba|on request|on application|call|contact us|quote|free of charge|varies|negotiable)\b/i.test(s) && !/\d/.test(s)) {
    return { price: null, currency, unsure: [`No price given (“${s.slice(0, 40)}”)`] };
  }
  const tokens = [...s.matchAll(/\d[\d.,\s]*\d(?:k\b)?|\d(?:k\b)?/gi)].map((m) => m[0].trim());
  if (!tokens.length) return { price: null, currency, unsure: [`No price found in “${s.slice(0, 40)}”`] };
  const first = readAmount(tokens[0]);
  if (!first) return { price: null, currency, unsure: [`Couldn’t read the price “${s.slice(0, 40)}”`] };
  if (first.note) unsure.push(first.note);
  if (/\b(from|starting|starts|min(imum)?|upwards|\+$)/i.test(s) || /\d\s*\+/.test(s)) unsure.push("The price starts from this amount");
  const per = s.match(PER);
  if (per) unsure.push(`The price is per ${PER_WORD[(per[1] ?? per[2]).toLowerCase()] ?? (per[1] ?? per[2]).toLowerCase()}`);
  if (tokens.length > 1 && /\d\s*(-|–|—|to)\s*[^\d]{0,3}\d/i.test(s)) {
    const second = readAmount(tokens[1]);
    unsure.push(`A range${second ? ` up to ${second.n.toLocaleString("en-GB")}` : ""}: the lower price was used`);
  }
  return { price: first.n, currency, unsure };
}

// ---------- finding the columns of a spreadsheet ----------
export type ColumnMap = Partial<Record<ImportField, number>>;
export type Cell = string | number | boolean | Date | null | undefined;

const HEADINGS: [ImportField, RegExp][] = [
  ["email", /^(contact )?e-?mail( address)?$|^email$/],
  ["phone", /^(contact )?(phone|telephone|tel|mobile|cell)( (number|no))?$|^contact (number|no)$/],
  ["serviceType", /^(service )?(type|category)$|^service category$/],
  ["currency", /^(currency|ccy|cur)$/],
  ["timeline", /^(timeline|timescale|turnaround( time)?|lead ?time|delivery( time)?|duration|time ?frame|time to deliver|how long|completion time)$/],
  ["price", /^(price|prices|rate|rates|fee|fees|cost|costs|amount|charge|day rate|hourly rate|unit price|price per (unit|item)|our price|total|supplier price|cost price|net price)$/],
  ["description", /^(description|details|notes?|scope|includes|what'?s included|summary|comments?|info)$/],
  ["serviceName", /^(service|services|service name|product|products|package|packages|item|items|offering|speciality|specialty|specialism|work|job)$/],
  ["supplierName", /^(supplier|suppliers|supplier name|company|company name|business|business name|vendor|provider|agency|firm|contractor|partner)$/],
];

/**
 * When no heading matches exactly: a heading containing one of these words, such as "Monthly fee"
 * or "Service offered". Checked in this order, so "Service description" is a description.
 */
const HEADING_WORDS: [ImportField, RegExp][] = [
  ["email", /\be-?mail\b/],
  ["phone", /\b(phone|telephone|tel|mobile)\b/],
  ["currency", /\bcurrency\b/],
  ["serviceType", /\b(service|product) (type|category)\b|\bcategory\b/],
  ["timeline", /\b(timeline|timescale|turnaround|lead ?time|delivery|duration|time ?frame)\b/],
  ["description", /\b(description|details|notes|scope|included|summary)\b/],
  ["price", /\b(price|prices|pricing|cost|costs|fee|fees|rate|rates|charge|charges|amount|tariff)\b/],
  ["serviceName", /\b(service|services|product|products|package|packages|offering|offerings)\b/],
  ["supplierName", /\b(supplier|company|business|vendor|provider|agency|firm|contractor)\b/],
];

const cellText = (c: Cell): string => (c == null ? "" : c instanceof Date ? c.toISOString().slice(0, 10) : String(c)).trim();

/** "Price (GBP)" → field price, currency GBP. "Name" counts as the supplier only beside a service column. */
function readHeading(raw: string): { field: ImportField | "name" | null; currency: string | null } {
  const currency = parseCurrency(raw.match(/\(([^)]*)\)|\[([^\]]*)\]/)?.slice(1).find(Boolean) ?? (/[£€$]/.test(raw) ? raw : ""));
  const h = raw.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, "").replace(/[£€$:*#]/g, "").replace(/[_\s]+/g, " ").trim();
  if (h === "name") return { field: "name", currency };
  for (const [field, re] of HEADINGS) if (re.test(h)) return { field, currency };
  for (const [field, re] of HEADING_WORDS) if (re.test(h)) return { field, currency };
  return { field: null, currency };
}

export type TableColumns = { headerRow: number; map: ColumnMap; currency: string | null };

/** Find the heading row in the first 15 rows: the one naming the most columns, with a service or a price. */
export function findColumns(table: Cell[][]): TableColumns | null {
  let best: TableColumns | null = null;
  let bestScore = 0;
  for (let r = 0; r < Math.min(table.length, 15); r++) {
    const map: ColumnMap = {};
    let nameCol: number | null = null;
    let currency: string | null = null;
    table[r].forEach((c, i) => {
      const { field, currency: cur } = readHeading(cellText(c));
      if (field === "name") nameCol ??= i;
      else if (field && map[field] == null) map[field] = i;
      if (field === "price" && cur) currency = cur;
    });
    if (nameCol != null) {
      if (map.serviceName != null && map.supplierName == null) map.supplierName = nameCol;
      else if (map.serviceName == null) map.serviceName = nameCol;
    }
    const score = Object.keys(map).length;
    if ((map.serviceName != null || map.price != null) && score >= 2 && score > bestScore) {
      best = { headerRow: r, map, currency };
      bestScore = score;
    }
  }
  return best;
}

// ---------- working out columns from what's in them ----------
type Look = "money" | "email" | "phone" | "url" | "yesno" | "number" | "timeline" | "text";

const MONEY = /^(from\s+|starting at\s+|about\s+)?([£€$]\s?\d|(gbp|eur|usd)\s?\d)|^\d[\d,]*(\.\d+)?\s?(gbp|eur|usd|p)\b|^(poa|tbc|price on application)$/i;
const LOOKS_EMAIL = /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/;
const LOOKS_PHONE = /^(\+\d{1,3}[\s-]?|0)[\d\s()-]{8,16}$/;
const LOOKS_TIME = /^(\d+([-–]\d+)?\s*(working\s+)?(hour|hr|day|week|wk|month)s?|same day|next day|ongoing|monthly|weekly|annually|one[- ]off)\b/i;

function look(c: Cell): Look | null {
  const s = cellText(c);
  if (!s) return null;
  if (typeof c === "number") return "number";
  if (MONEY.test(s)) return "money";
  if (LOOKS_EMAIL.test(s)) return "email";
  if (/^(https?:\/\/|www\.)/i.test(s)) return "url";
  if (LOOKS_PHONE.test(s) && s.replace(/\D/g, "").length >= 10) return "phone";
  if (/^(true|false|yes|no|y|n)$/i.test(s)) return "yesno";
  if (/^-?[\d,]+(\.\d+)?%?$/.test(s)) return "number";
  if (LOOKS_TIME.test(s)) return "timeline";
  return "text";
}

/**
 * Which column is which, from what's in the cells, for a table whose headings mean nothing to the
 * rules (or that has none). Needs a column where most cells are money (£, €, $, a currency code or
 * POA) and a column of short text for the service: plain numbers alone aren't taken as prices, so a
 * report of counts or codes isn't read as a price list. Null when there's no such pair.
 */
export function guessColumns(table: Cell[][]): TableColumns | null {
  const start = table.findIndex((r) => r.filter((c) => cellText(c) !== "").length >= 2);
  if (start < 0) return null;
  const body = table.slice(start, start + 60);
  const width = Math.max(...body.map((r) => r.length));
  const cols = Array.from({ length: width }, (_, i) => {
    const values = body.slice(1).map((r) => r[i]).filter((c) => cellText(c) !== "");
    const counts: Partial<Record<Look, number>> = {};
    for (const v of values) {
      const k = look(v)!;
      counts[k] = (counts[k] ?? 0) + 1;
    }
    const share = (k: Look) => (values.length ? (counts[k] ?? 0) / values.length : 0);
    const texts = values.map(cellText);
    return {
      i,
      share,
      filled: values.length,
      avgLength: texts.reduce((n, t) => n + t.length, 0) / (texts.length || 1),
      distinct: new Set(texts.map((t) => t.toLowerCase())).size / (texts.length || 1),
    };
  });
  const rows = body.length - 1;
  const best = (pick: (c: (typeof cols)[number]) => number, min: number, taken: number[]) =>
    cols.filter((c) => !taken.includes(c.i) && c.filled >= Math.max(1, rows / 3)).map((c) => ({ i: c.i, s: pick(c) })).filter((c) => c.s >= min).sort((a, b) => b.s - a.s)[0]?.i;

  const map: ColumnMap = {};
  const taken: number[] = [];
  const set = (f: ImportField, i: number | undefined) => {
    if (i == null) return;
    map[f] = i;
    taken.push(i);
  };
  set("price", best((c) => c.share("money"), 0.5, taken));
  if (map.price == null) return null;
  set("email", best((c) => c.share("email"), 0.6, taken));
  set("phone", best((c) => c.share("phone"), 0.6, taken));
  set("timeline", best((c) => c.share("timeline"), 0.5, taken));
  const text = cols.filter((c) => !taken.includes(c.i) && c.share("text") >= 0.6 && c.filled >= Math.max(1, rows / 3));
  // The description is the long text; the service is short and mostly different on each row; a
  // supplier's name repeats down a grouped list, or comes first.
  const long = text.filter((c) => c.avgLength > 50).sort((a, b) => b.avgLength - a.avgLength)[0];
  const short = text.filter((c) => c !== long && c.avgLength <= 80);
  let service = [...short].sort((a, b) => b.distinct - a.distinct || b.i - a.i)[0];
  let supplier = short.filter((c) => c !== service).sort((a, b) => a.distinct - b.distinct || a.i - b.i)[0];
  if (!service && long) service = long;
  if (service && supplier && supplier.distinct === service.distinct && supplier.i > service.i) [service, supplier] = [supplier, service];
  if (!service) return null;
  set("serviceName", service.i);
  if (supplier) set("supplierName", supplier.i);
  if (long && long !== service) set("description", long.i);

  // The first row is headings unless it looks like the rows under it (money in the price column).
  const headed = look(table[start][map.price]) !== "money";
  return { headerRow: headed ? start : start - 1, map, currency: null };
}

/** Whether a table has anything that could be a price: a price heading, or cells that look like money. */
export function hasPrices(table: Cell[][]): boolean {
  if (table.slice(0, 15).some((r) => r.some((c) => typeof c === "string" && readHeading(c).field === "price"))) return true;
  return table.slice(0, 60).some((r) => r.some((c) => look(c) === "money"));
}

/** The heading row and a few rows under it, for Claude to work out the columns when the rules can't. */
export function tableSample(table: Cell[][], rows = 6): string[][] {
  return table.slice(0, rows + 4).map((r) => r.slice(0, 20).map((c) => cellText(c).slice(0, 80)));
}

/**
 * The services in a table, given which column is which. Blank rows are skipped. In grouped price
 * lists the supplier's name (and email and phone) is often only on its first row, so it carries
 * down to the rows under it until the next name.
 */
export function rowsFromTable(table: Cell[][], cols: TableColumns, defaults: { supplierName?: string | null } = {}): { rows: ImportedService[]; tooMany: boolean } {
  const out: ImportedService[] = [];
  let carry = { supplierName: defaults.supplierName?.trim() || null, email: null as string | null, phone: null as string | null };
  let tooMany = false;
  const get = (row: Cell[], f: ImportField) => (cols.map[f] == null ? "" : cellText(row[cols.map[f]!]));
  for (let r = cols.headerRow + 1; r < table.length; r++) {
    const row = table[r] ?? [];
    if (row.every((c) => cellText(c) === "")) continue;
    const supplier = get(row, "supplierName");
    if (supplier) carry = { supplierName: supplier, email: null, phone: null };
    const email = get(row, "email") || null;
    const phone = get(row, "phone") || null;
    if (supplier || !carry.email) carry.email = email ?? carry.email;
    if (supplier || !carry.phone) carry.phone = phone ?? carry.phone;
    const service = get(row, "serviceName");
    const typeCell = get(row, "serviceType");
    const priceCell = cols.map.price == null ? null : row[cols.map.price];
    // A row that only names a supplier (a group heading) adds no service.
    if (!service && !typeCell && cellText(priceCell) === "") continue;
    if (out.length >= RULES_MAX_ROWS) {
      tooMany = true;
      break;
    }
    const p = parsePrice(typeof priceCell === "number" ? priceCell : cellText(priceCell));
    const currencyCell = get(row, "currency");
    out.push({
      line: r + 1,
      supplierName: carry.supplierName,
      email: email ?? carry.email,
      phone: phone ?? carry.phone,
      serviceName: service || typeCell || null,
      serviceType: typeCell || null,
      description: get(row, "description") || null,
      price: p.price,
      currency: parseCurrency(currencyCell) ?? p.currency ?? cols.currency,
      timeline: get(row, "timeline") || null,
      unsure: p.unsure,
    });
  }
  return { rows: out, tooMany };
}

// ---------- tidying and checking a row ----------
/** The service type as SMB names it, from what the file or Claude said, or worked out from the name. */
export function matchServiceType(given: string | null, ...texts: (string | null)[]): string | null {
  const g = given?.trim().toLowerCase();
  if (g) {
    const exact = CATEGORIES.find((c) => c.toLowerCase() === g);
    if (exact) return exact;
    const guessed = detectServiceType(given);
    if (guessed) return guessed;
  }
  return detectServiceType(...texts);
}

const CHECK: Partial<Record<ImportField, EditableField>> = {
  supplierName: "supplierName", email: "email", phone: "phone", serviceName: "serviceName", description: "description", timeline: "timeline",
};

/**
 * Tidy a row read from a file and check it against the same rules as editing a cell (U1).
 * `errors` must be fixed before the row can be imported; `unsure` only asks staff to look.
 */
export function tidyRow(r: ImportedService): { row: ImportedService; errors: string[] } {
  const errors: string[] = [];
  const row: ImportedService = { ...r, unsure: [...r.unsure] };
  for (const [f, cell] of Object.entries(CHECK) as [ImportField, EditableField][]) {
    const v = row[f];
    if (v == null || v === "") {
      (row as Record<ImportField, unknown>)[f] = null;
      continue;
    }
    // Long text is cut to fit rather than refused.
    const raw = f === "description" ? String(v).slice(0, 4000) : f === "timeline" ? String(v).slice(0, 120) : String(v);
    const c = parseCell(cell, raw);
    if (c.ok) (row as Record<ImportField, unknown>)[f] = c.value;
    else if (f === "email" || f === "phone") {
      row.unsure.push(`“${raw.slice(0, 60)}” isn’t a valid ${f === "email" ? "email address" : "phone number"}, so it was left out`);
      (row as Record<ImportField, unknown>)[f] = null;
    } else errors.push(c.error);
  }
  if (!row.supplierName) errors.push("Give the supplier a name");
  if (!row.serviceName) errors.push("Name the service");
  if (row.price != null && (!Number.isFinite(row.price) || row.price < 0 || row.price > 9_999_999_999)) {
    errors.push("Check the price");
    row.price = null;
  }
  const cur = row.currency?.trim().toUpperCase() || null;
  if (cur && !/^[A-Z]{3}$/.test(cur)) errors.push("Use a three-letter currency code, like GBP");
  row.currency = cur;
  if (row.price != null && !cur) {
    row.currency = "GBP";
    row.unsure.push("No currency shown, so pounds (GBP) was assumed");
  }
  row.serviceType = row.typeSet ? (CATEGORIES.includes(row.serviceType ?? "") ? row.serviceType : null) : matchServiceType(row.serviceType, row.serviceName, row.description);
  row.unsure = [...new Set(row.unsure)];
  return { row, errors };
}

// ---------- matching to the supplier table ----------
/** For matching names: lower case, no punctuation, no "Ltd" or "Limited" at the end. */
export function normaliseName(s: string): string {
  return s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\b(ltd|limited|llp|plc|inc|llc|co|company|uk|the)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type PlanKind = "new_supplier" | "new_service" | "change" | "same" | "managed" | "invalid";
export const KIND_LABEL: Record<PlanKind, string> = {
  new_supplier: "New supplier",
  new_service: "New service",
  change: "Changes",
  same: "Same as now",
  managed: "Supplier manages this price",
  invalid: "Needs fixing",
};

export type FieldChange = { field: ImportField; from: string | null; to: string | null };

export type PlannedRow = ImportedService & {
  kind: PlanKind;
  errors: string[];
  /** The existing supplier and row this matched, if any. */
  supplierId: string | null;
  matchedSupplier: string | null;
  serviceId: string | null;
  matchedService: string | null;
  /** The matched row's last update, so a row changed after the preview isn't overwritten. */
  stamp: string | null;
  changes: FieldChange[];
  /** Ticked to import by default: new and changed rows that need no closer look. */
  tick: boolean;
};

const show = (f: ImportField, v: unknown): string | null => (v == null || v === "" ? null : f === "price" ? String(Number(v)) : String(v));

/**
 * Work out what each imported service would do. A supplier matches by email, then by name; a
 * service matches by name within that supplier, then by type if the supplier has only one row of
 * that type. A blank in the file never blanks a value in the table, and an existing service type
 * isn't replaced by a guess.
 */
export function planImport(rows: ImportedService[], existing: SupplierServiceRow[]): PlannedRow[] {
  const bySupplier = new Map<string, SupplierServiceRow[]>();
  for (const r of existing) bySupplier.set(r.supplierId, [...(bySupplier.get(r.supplierId) ?? []), r]);
  const suppliers = [...bySupplier.values()].map((rs) => rs[0]);
  const used = new Set<string>();

  return rows.map((input) => {
    const { row, errors } = tidyRow(input);
    const base: PlannedRow = { ...row, kind: "invalid", errors, supplierId: null, matchedSupplier: null, serviceId: null, matchedService: null, stamp: null, changes: [], tick: false };
    const email = row.email?.toLowerCase();
    const name = row.supplierName ? normaliseName(row.supplierName) : "";
    const sup =
      (email && suppliers.find((s) => s.email?.toLowerCase() === email)) ||
      (name && suppliers.find((s) => normaliseName(s.supplierName) === name)) ||
      null;
    if (sup) {
      base.supplierId = sup.supplierId;
      base.matchedSupplier = sup.supplierName;
    }
    if (errors.length) return base;
    if (!sup) return { ...base, kind: "new_supplier", tick: row.unsure.length === 0 };

    const theirs = (bySupplier.get(sup.supplierId) ?? []).filter((r) => !used.has(r.id));
    const svcName = normaliseName(row.serviceName ?? "");
    const sameType = row.serviceType ? theirs.filter((r) => r.serviceType === row.serviceType) : [];
    const target = theirs.find((r) => normaliseName(r.serviceName) === svcName) ?? (sameType.length === 1 ? sameType[0] : null);

    const contact: FieldChange[] = [];
    if (row.email && row.email.toLowerCase() !== (sup.email ?? "").toLowerCase()) contact.push({ field: "email", from: sup.email, to: row.email });
    if (row.phone && row.phone !== sup.phone) contact.push({ field: "phone", from: sup.phone, to: row.phone });
    if (!target) return { ...base, kind: "new_service", changes: contact, tick: row.unsure.length === 0 };

    used.add(target.id);
    const changes: FieldChange[] = [];
    const compare: [ImportField, unknown, unknown][] = [
      ["serviceName", row.serviceName, target.serviceName],
      ["description", row.description, target.description],
      ["price", row.price, target.price],
      ["timeline", row.timeline, target.timeline],
    ];
    if (row.price != null) compare.push(["currency", row.currency, target.currency]);
    if (!target.serviceType) compare.push(["serviceType", row.serviceType, target.serviceType]);
    for (const [f, to, from] of compare) {
      if (to == null || to === "") continue;
      const a = show(f, to);
      const b = show(f, from);
      if (f === "serviceName" || f === "description" || f === "timeline" ? a?.trim() !== b?.trim() : a !== b) changes.push({ field: f, from: b, to: a });
    }
    // Matched by type, under another name: keep the table's name unless it was only the type.
    const renamed = changes.find((c) => c.field === "serviceName");
    const onlyTheType = normaliseName(target.serviceName) === normaliseName(target.serviceType ?? "");
    if (renamed && (!onlyTheType || normaliseName(renamed.to ?? "") === normaliseName(target.serviceName))) changes.splice(changes.indexOf(renamed), 1);
    const all = [...changes, ...contact];
    const matched = { ...base, serviceId: target.id, matchedService: target.serviceName, stamp: target.updatedAt, changes: all };
    if (target.packageId) return { ...matched, kind: "managed", tick: false };
    if (!all.length) return { ...matched, kind: "same", tick: false };
    return { ...matched, kind: "change", tick: row.unsure.length === 0 };
  });
}

export type ImportCounts = Record<PlanKind, number>;
export function countKinds(rows: PlannedRow[]): ImportCounts {
  const c = { new_supplier: 0, new_service: 0, change: 0, same: 0, managed: 0, invalid: 0 } satisfies ImportCounts;
  for (const r of rows) c[r.kind]++;
  return c;
}

/** Whether a row can be ticked at all. */
export const canImport = (r: PlannedRow) => r.kind === "new_supplier" || r.kind === "new_service" || r.kind === "change";

// ---------- what gets saved ----------
const COLUMN: Partial<Record<ImportField, string>> = {
  serviceName: "service_name", serviceType: "service_type", description: "description", price: "price", currency: "currency", timeline: "timeline",
};

export type SaveItem =
  | { action: "add"; supplier_id: string | null; new_supplier: string | null; email: string | null; phone: string | null; service: Record<string, unknown> }
  | { action: "update"; service_id: string; stamp: string; email: string | null; phone: string | null; fields: Record<string, unknown> };

/** The rows to save, in the shape staff_import_supplier_rows() takes. Rows that can't be imported are left out. */
export function toSave(rows: PlannedRow[], markupPct: number): SaveItem[] {
  const out: SaveItem[] = [];
  for (const r of rows) {
    if (!r.tick || !canImport(r)) continue;
    const contact = {
      email: r.changes.some((c) => c.field === "email") || r.kind === "new_supplier" ? r.email : null,
      phone: r.changes.some((c) => c.field === "phone") || r.kind === "new_supplier" ? r.phone : null,
    };
    if (r.kind === "change") {
      const fields: Record<string, unknown> = {};
      for (const c of r.changes) if (COLUMN[c.field]) fields[COLUMN[c.field]!] = c.field === "price" ? Number(c.to) : c.to;
      out.push({ action: "update", service_id: r.serviceId!, stamp: r.stamp!, ...contact, fields });
    } else {
      out.push({
        action: "add",
        supplier_id: r.kind === "new_service" ? r.supplierId : null,
        new_supplier: r.kind === "new_supplier" ? r.supplierName : null,
        ...contact,
        service: {
          service_name: r.serviceName,
          service_type: r.serviceType,
          description: r.description,
          price: r.price,
          currency: r.currency ?? "GBP",
          timeline: r.timeline,
          markup_pct: markupPct,
        },
      });
    }
  }
  return out;
}

export type SkipReason = "changed" | "removed" | "supplier_managed";
export const SKIP_TEXT: Record<SkipReason, string> = {
  changed: "someone changed it after you checked the file",
  removed: "it was removed after you checked the file",
  supplier_managed: "the supplier manages this price in their portal",
};
