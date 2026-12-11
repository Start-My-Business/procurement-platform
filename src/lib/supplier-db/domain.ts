// The staff supplier table (docs/UPDATE_SUPPLIERS.md, stage U1): one row per supplier service.
// Pure rules only: prices, currencies, checking an edited cell, guessing a service type, filtering
// and sorting, and the wording of the history. The database enforces the same rules
// (supabase/migrations/20261218000000_supplier_database.sql).
import * as z from "zod/v4";
import { CATEGORIES, gbp, withMarkup } from "@/lib/procurement/domain";

// ---------- where rows come from ----------
export const SOURCES = ["self_registered", "file_import", "email", "staff"] as const;
export type SupplierSource = (typeof SOURCES)[number];
export const SOURCE_LABEL: Record<SupplierSource, string> = {
  self_registered: "Self-registered",
  file_import: "File import",
  email: "Email",
  staff: "Added by staff",
};

export type ChangeVia = "staff" | "supplier" | "import" | "email" | "system";

// ---------- money ----------
/** The markup on a new row (docs/DECISIONS.md B1). Staff change it per row. */
export const DEFAULT_SERVICE_MARKUP = 30;

/** Common currencies first; any three-letter code is accepted (S5: prices stay in the supplier's currency). */
export const CURRENCIES = ["GBP", "EUR", "USD", "AUD", "CAD", "CHF", "AED", "INR", "PKR", "NZD", "SGD", "HKD", "ZAR", "SEK", "NOK", "DKK", "PLN", "JPY", "CNY"];

/** What customers will be quoted: price plus markup, to the nearest whole unit, as the database works it out. */
export const customerPrice = (price: number | null, markupPct: number) => (price == null ? null : withMarkup(price, markupPct));

/** £1,200 for pounds; other currencies with their own symbol or code, e.g. €1,200 or US$1,200. */
export function money(n: number | null | undefined, currency = "GBP"): string {
  if (n == null || Number.isNaN(n)) return "—";
  if (currency === "GBP") return gbp(n);
  const whole = Math.abs(n - Math.round(n)) < 0.005;
  try {
    return n.toLocaleString("en-GB", { style: "currency", currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
  } catch {
    return `${currency} ${n.toLocaleString("en-GB", { maximumFractionDigits: 2 })}`;
  }
}

// ---------- a row ----------
export type SupplierServiceRow = {
  id: string;
  supplierId: string;
  supplierName: string;
  /** Approved suppliers can be given work; everyone else is listed only (S7). */
  approved: boolean;
  email: string | null;
  phone: string | null;
  serviceName: string;
  serviceType: string | null;
  description: string | null;
  price: number | null;
  currency: string;
  timeline: string | null;
  markupPct: number;
  customerPrice: number | null;
  source: SupplierSource;
  sourceRef: string | null;
  /** The file import that added this row (stage U2), to link to the original file. */
  sourceImport?: string | null;
  packageId: string | null;
  updatedAt: string;
  updatedVia: ChangeVia;
  updatedBy: string | null;
};

// ---------- editing a cell ----------
export const EDITABLE = ["supplierName", "email", "phone", "serviceName", "description", "price", "currency", "timeline", "markupPct", "serviceType"] as const;
export type EditableField = (typeof EDITABLE)[number];
export const FIELD_LABEL: Record<EditableField, string> = {
  supplierName: "Supplier name",
  email: "Email",
  phone: "Phone",
  serviceName: "Service",
  description: "Description",
  price: "Price",
  currency: "Currency",
  timeline: "Timeline",
  markupPct: "Markup",
  serviceType: "Service type",
};
/** Name, email and phone belong to the supplier, so changing them changes every row of theirs. */
export const SUPPLIER_LEVEL: ReadonlySet<EditableField> = new Set(["supplierName", "email", "phone"]);

const blankToNull = (v: string) => (v.trim() === "" ? null : v.trim());
const amount = (v: string) => v.replace(/[£$€,\s]|[A-Za-z]{3}$/g, "").replace(/%$/, "");

const CELL: Record<EditableField, z.ZodType<string | number | null>> = {
  supplierName: z.string().trim().min(1, "Give the supplier a name").max(120, "Keep the name under 120 characters"),
  email: z.string().transform(blankToNull).pipe(z.email("Enter an email address, or leave it blank").max(200).nullable()),
  phone: z
    .string()
    .transform(blankToNull)
    .pipe(
      z
        .string()
        .max(40, "Keep the phone number under 40 characters")
        .regex(/^\+?[0-9 ()\-.]+(?:\s?(?:ext\.?|x)\s?\d+)?$/i, "Enter a phone number, or leave it blank")
        .refine((v) => (v.match(/\d/g) ?? []).length >= 6, "Enter a phone number, or leave it blank")
        .nullable()
    ),
  serviceName: z.string().trim().min(1, "Name the service").max(200, "Keep the service name under 200 characters"),
  description: z.string().transform(blankToNull).pipe(z.string().max(4000, "Keep the description under 4,000 characters").nullable()),
  price: z
    .string()
    .transform((v) => (v.trim() === "" ? null : Number(amount(v))))
    .pipe(z.number({ message: "Enter a price, like 950 or 950.50" }).min(0, "The price can’t be negative").max(9_999_999_999, "That price is too large").nullable())
    .transform((v) => (v == null ? null : Math.round(v * 100) / 100)),
  currency: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(z.string().regex(/^[A-Z]{3}$/, "Use a three-letter currency code, like GBP")),
  timeline: z.string().transform(blankToNull).pipe(z.string().max(120, "Keep the timeline under 120 characters").nullable()),
  markupPct: z
    .string()
    .transform((v) => (v.trim() === "" ? Number.NaN : Number(amount(v))))
    .pipe(z.number({ message: "Enter a markup between 0% and 100%" }).min(0, "Enter a markup between 0% and 100%").max(100, "Enter a markup between 0% and 100%"))
    .transform((v) => Math.round(v * 100) / 100),
  serviceType: z
    .string()
    .transform(blankToNull)
    .pipe(z.enum(CATEGORIES as [string, ...string[]], { message: "Choose one of SMB’s services, or Not matched" }).nullable()),
};

export type CellResult = { ok: true; value: string | number | null } | { ok: false; error: string };

/** Check what staff typed into a cell. Blank clears optional cells; Price "£1,200" reads as 1200. */
export function parseCell(field: EditableField, raw: string): CellResult {
  const r = CELL[field].safeParse(raw);
  if (r.success) return { ok: true, value: r.data };
  const msg = r.error.issues[0]?.message;
  return { ok: false, error: msg && !/^Invalid/.test(msg) ? msg : `Check the ${FIELD_LABEL[field].toLowerCase()} and try again.` };
}

/** The value a cell shows in its editor. */
export function cellValue(row: SupplierServiceRow, field: EditableField): string {
  const v = row[field];
  return v == null ? "" : String(v);
}

// ---------- detecting the service type ----------
// Keyword rules, most specific first. The non-AI fallback; U2's import asks Claude first.
const TYPE_RULES: [RegExp, string][] = [
  [/trade ?marks?\b/, "Trade mark"],
  [/company formation|incorporat|form(ing)? (a |your )?(limited )?company|register(ing)? (a |your )?company|\bltd\b set ?up/, "Company formation"],
  [/\bs?eis\b/, "SEIS & EIS"],
  [/pitch ?deck/, "Pitch deck"],
  [/business plan/, "Business plans"],
  [/bank(ing)? (account|setup|set up)|business banking/, "Business banking setup"],
  [/bookkeep|accountan|accounting|year[- ]end accounts|vat return|tax return|self[- ]assessment/, "Bookkeeping & accounting"],
  [/payroll|\bhr\b|human resources|employment law/, "HR & payroll"],
  [/\bseo\b|search engine|local search|google business profile/, "SEO"],
  [/\blogos?\b|brand identity|branding/, "Logo design"],
  [/social media|instagram|tiktok|facebook|linkedin ads|paid social/, "Social media marketing"],
  [/mobile app|\bios\b|android|flutter|react native/, "Mobile app development"],
  [/\bmvp\b|minimum viable|prototype/, "MVP development"],
  [/web ?site|web design|wordpress|webflow|shopify|squarespace|landing page|e-?commerce site/, "Website design & creation"],
  [/software|web app|\bsaas\b|bespoke (system|platform)|api integration/, "Software development"],
  [/copywrit|content writ|blog|articles?\b/, "Content writing"],
  [/contracts?\b|solicitor|legal|terms and conditions|shareholder agreement/, "Legal assistance & contracts"],
  [/insurance/, "Insurance"],
  [/cyber|it support|managed it|\bit services\b/, "IT & cyber"],
  [/mentor|coaching|business coach/, "Startup mentoring"],
  [/virtual office|registered office|office address|mail forwarding/, "Office presence"],
  [/funding|investor|investment readiness|grants?\b|fundrais/, "Startup funding"],
  [/crm|software tools|saas tools|productivity tools/, "Small business software tools"],
];

/** SMB's service for a service name or description, or null if nothing fits. Staff can change it. */
export function detectServiceType(...texts: (string | null | undefined)[]): string | null {
  const text = texts.filter(Boolean).join(" ").toLowerCase();
  if (!text.trim()) return null;
  const exact = CATEGORIES.find((c) => c.toLowerCase() === text.trim());
  if (exact) return exact;
  return TYPE_RULES.find(([re]) => re.test(text))?.[1] ?? null;
}

// ---------- filtering and sorting ----------
export const SORTS = ["updated", "supplier", "service", "price", "customer", "markup", "type", "source"] as const;
export type SortKey = (typeof SORTS)[number];
export const SORT_LABEL: Record<SortKey, string> = {
  updated: "Last updated",
  supplier: "Supplier",
  service: "Service",
  price: "Price",
  customer: "Customer price",
  markup: "Markup",
  type: "Service type",
  source: "Source",
};
/** "none" means rows with no service type yet. */
export type ServiceQuery = { q: string; source: SupplierSource | null; type: string | null; sort: SortKey; dir: "asc" | "desc" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Read the filters from the page address, ignoring anything unexpected. */
export function parseQuery(sp: Record<string, string | string[] | undefined>): ServiceQuery {
  const source = one(sp.source);
  const type = one(sp.type);
  const sort = one(sp.sort);
  const dir = one(sp.dir);
  const s: SortKey = (SORTS as readonly string[]).includes(sort) ? (sort as SortKey) : "updated";
  return {
    q: one(sp.q).trim().slice(0, 100),
    source: (SOURCES as readonly string[]).includes(source) ? (source as SupplierSource) : null,
    type: type === "none" || CATEGORIES.includes(type) ? type : null,
    sort: s,
    // Newest first by default; names A to Z.
    dir: dir === "asc" || dir === "desc" ? dir : s === "updated" ? "desc" : "asc",
  };
}

export function filterServices(rows: SupplierServiceRow[], q: Pick<ServiceQuery, "q" | "source" | "type">): SupplierServiceRow[] {
  const words = q.q.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => {
    if (q.source && r.source !== q.source) return false;
    if (q.type === "none" ? r.serviceType !== null : q.type && r.serviceType !== q.type) return false;
    const hay = [r.supplierName, r.serviceName, r.serviceType, r.description, r.email, r.phone, r.sourceRef].filter(Boolean).join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

const sortValue = (r: SupplierServiceRow, k: SortKey): string | number | null => {
  switch (k) {
    case "updated": return r.updatedAt;
    case "supplier": return `${r.supplierName.toLowerCase()} ${r.serviceName.toLowerCase()}`;
    case "service": return r.serviceName.toLowerCase();
    case "price": return r.price;
    case "customer": return r.customerPrice;
    case "markup": return r.markupPct;
    case "type": return r.serviceType?.toLowerCase() ?? null;
    case "source": return SOURCE_LABEL[r.source];
  }
};

/** Blanks (no price yet, no type yet) always go last. Prices sort by amount, whatever the currency. */
export function sortServices(rows: SupplierServiceRow[], sort: SortKey, dir: "asc" | "desc"): SupplierServiceRow[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = sortValue(a, sort);
    const y = sortValue(b, sort);
    if (x == null || y == null) return x == null && y == null ? 0 : x == null ? 1 : -1;
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return c * sign || a.supplierName.localeCompare(b.supplierName) || a.serviceName.localeCompare(b.serviceName);
  });
}

// ---------- history ----------
export type HistoryEntry = {
  id: string;
  serviceId: string | null;
  supplierId: string | null;
  label: string | null;
  /** A database column, or "created" / "removed". */
  field: string;
  oldValue: string | null;
  newValue: string | null;
  changedAt: string;
  changedBy: string | null;
  via: ChangeVia;
  sourceRef: string | null;
};

const DB_FIELD: Record<string, EditableField> = {
  supplier_name: "supplierName",
  email: "email",
  phone: "phone",
  service_name: "serviceName",
  service_type: "serviceType",
  description: "description",
  price: "price",
  currency: "currency",
  timeline: "timeline",
  markup_pct: "markupPct",
};

const shown = (field: EditableField | undefined, v: string, currency: string) => {
  if (field === "price") return money(Number(v), currency);
  if (field === "markupPct") return `${Number(v)}%`;
  if (field === "description") return `“${v.length > 80 ? `${v.slice(0, 79)}…` : v}”`;
  return v;
};

/** "Price changed from £800 to £900". `currency` is the row's, for showing prices. */
export function describeChange(e: Pick<HistoryEntry, "field" | "oldValue" | "newValue">, currency = "GBP"): string {
  if (e.field === "created") return "Added";
  if (e.field === "removed") return "Removed";
  const f = DB_FIELD[e.field];
  const label = f ? FIELD_LABEL[f] : e.field;
  if (e.oldValue == null && e.newValue != null) return `${label} set to ${shown(f, e.newValue, currency)}`;
  if (e.newValue == null && e.oldValue != null) return `${label} cleared (was ${shown(f, e.oldValue, currency)})`;
  return `${label} changed from ${shown(f, e.oldValue ?? "", currency)} to ${shown(f, e.newValue ?? "", currency)}`;
}

/**
 * The currency each history line's prices were in, at the time. `history` is newest first;
 * `current` is the row's currency now. A price changed in pounds before the row moved to euros
 * still reads in pounds.
 */
export function currencyAt(history: Pick<HistoryEntry, "id" | "field" | "oldValue">[], current: string): Map<string, string> {
  const out = new Map<string, string>();
  let cur = current;
  for (const h of history) {
    out.set(h.id, cur);
    if (h.field === "currency" && h.oldValue) cur = h.oldValue;
  }
  return out;
}

/** "by Diane (staff)", "from a file import: rates.xlsx", "from email: info@uci-ltd.com". */
export function describeVia(e: Pick<HistoryEntry, "via" | "changedBy" | "sourceRef">): string {
  switch (e.via) {
    case "staff": return e.changedBy ? `by ${e.changedBy} (staff)` : "by staff";
    case "supplier": return e.changedBy ? `by ${e.changedBy} (the supplier)` : "by the supplier";
    case "import": return `from a file import${e.sourceRef ? `: ${e.sourceRef}` : ""}`;
    case "email": return `from email${e.sourceRef ? `: ${e.sourceRef}` : ""}`;
    case "system": return e.sourceRef ? `automatically (${e.sourceRef})` : "automatically";
  }
}

/** "Rankwise: SEO" */
export const rowLabel = (r: Pick<SupplierServiceRow, "supplierName" | "serviceName">) => `${r.supplierName}: ${r.serviceName}`;
/** Where the row came from, with the file name or mailbox. */
export const sourceText = (r: Pick<SupplierServiceRow, "source" | "sourceRef">) => (r.sourceRef && r.source !== "self_registered" ? `${SOURCE_LABEL[r.source]}: ${r.sourceRef}` : SOURCE_LABEL[r.source]);
