import "server-only";
// Demo mode's supplier table (stage U1), kept in memory. It follows the database's rules: rows for
// the panel's packages and services, a history line for every change, a supplier's own package
// changes recorded as "by the supplier", and new suppliers added by staff start not approved.
// Every supplier, price and contact here is a PLACEHOLDER.
import { demoContactEmail, demoUpdateContactEmail } from "@/lib/compliance/demo-store";
import { demoPackageList, demoSupplierList } from "@/lib/procurement/demo-store";
import { ActionError } from "@/lib/procurement/errors";
import { markupFor, type Supplier } from "@/lib/procurement/domain";
import type { Session } from "@/lib/session";
import { customerPrice, DEFAULT_SERVICE_MARKUP, type ChangeVia, type EditableField, type HistoryEntry, type SupplierServiceRow, type SupplierSource } from "./domain";
import type { SaveItem } from "./import";
import type { ImportRecord, ImportResult, NewService, SupplierDbRepo } from "./repo";

type DRow = Omit<SupplierServiceRow, "supplierName" | "approved" | "email" | "phone" | "customerPrice"> & {
  /** The package as last copied in, to spot the supplier's own changes. */
  pkg?: { name: string; category: string; summary: string; price: number; days: number | null };
};
type DState = {
  rows: DRow[];
  history: HistoryEntry[];
  phones: Record<string, string | null>;
  /** Each supplier's services as last synced, so only newly added ones get a row. */
  seen: Record<string, string[]>;
  seq: number;
  /** File imports (stage U2), with the uploaded file kept in memory. */
  imports: (ImportRecord & { bytes: Buffer | null; extracted?: unknown })[];
};

const g = globalThis as unknown as { __smbDemoSupplierDb?: DState };
const uid = () => `svc-${crypto.randomUUID().slice(0, 8)}`;
const daysText = (d: number | null) => (d == null ? null : d === 1 ? "1 day" : `${d} days`);
const supplierById = (id: string) => demoSupplierList().find((s) => s.id === id) ?? null;
const sourceOf = (supplierId: string): SupplierSource => (supplierId === "s5" ? "self_registered" : "staff");

function seed(): DState {
  const st: DState = { rows: [], history: [], phones: {}, seen: {}, seq: 0, imports: [] };
  const now = Date.now();
  // Two sample suppliers that came in another way, so every source label shows. Not approved (S7).
  const extra: [string, string, string[]][] = [
    ["s-imp", "Copperline Digital (sample)", ["SEO", "Website design & creation"]],
    ["s-mail", "Northgate Payroll (sample)", ["HR & payroll"]],
  ];
  for (const [id, name, categories] of extra) {
    if (!supplierById(id)) {
      demoSupplierList().push({
        id, name, categories, quality: null, onTimePct: null, csat: null, jobs: 0, typicalDays: null, priceBand: null, location: null,
        notes: "Sample supplier (placeholder).", regulatedBy: null, approved: false, tier: null, suspendedAt: null, matchable: [], kpiTime: null, kpiQuality: null, kpiCost: null,
      } as Supplier);
    }
  }
  const ago = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
  const add = (r: Omit<DRow, "id" | "updatedAt" | "updatedVia" | "updatedBy" | "packageId"> & { packageId?: string | null }, minutesAgo: number, via: ChangeVia = "system") => {
    const row: DRow = { id: uid(), packageId: null, updatedAt: ago(minutesAgo), updatedVia: via, updatedBy: null, ...r };
    st.rows.push(row);
    st.history.push({ id: String(++st.seq), serviceId: row.id, supplierId: row.supplierId, label: labelOf(row), field: "created", oldValue: null, newValue: row.serviceName, changedAt: row.updatedAt, changedBy: null, via, sourceRef: row.sourceRef });
    return row;
  };
  add({ supplierId: "s-imp", serviceName: "SEO audit and monthly SEO", serviceType: "SEO", description: "Sample row (placeholder). Technical audit, then monthly fixes and a report.", price: 800, currency: "GBP", timeline: "10 working days", markupPct: 30, source: "file_import", sourceRef: "supplier-rates-sample.xlsx" }, 60 * 26, "import");
  add({ supplierId: "s-imp", serviceName: "Website development", serviceType: "Website design & creation", description: "Sample row (placeholder). Five-page WordPress site.", price: 2400, currency: "EUR", timeline: "4 weeks", markupPct: 30, source: "file_import", sourceRef: "supplier-rates-sample.xlsx" }, 60 * 26, "import");
  add({ supplierId: "s-mail", serviceName: "Monthly payroll (up to 10 staff)", serviceType: "HR & payroll", description: "Sample row (placeholder). RTI submissions and payslips.", price: 95, currency: "GBP", timeline: "Monthly", markupPct: 30, source: "email", sourceRef: "info@uci-ltd.com" }, 60 * 3, "email");
  st.phones["s-imp"] = "0161 496 0123";
  demoUpdateContactEmail("s-imp", "hello@copperline.example");
  demoUpdateContactEmail("s-mail", "payroll@northgate.example");
  sync(st, true);
  return st;
}

/** The database triggers, for demo mode: packages and services become rows; package changes update them. */
function sync(st: DState, initial = false) {
  const rules = [{ id: "fallback", supplierId: null, category: null, percent: 30, isPlaceholder: false, note: null }];
  for (const p of demoPackageList()) {
    const row = st.rows.find((r) => r.packageId === p.id);
    const snap = { name: p.name, category: p.category, summary: p.summary, price: p.supplierPrice, days: p.turnaroundDays ?? null };
    if (!row) {
      const created: DRow = {
        id: uid(), supplierId: p.supplierId, packageId: p.id, serviceName: p.name, serviceType: p.category, description: p.summary,
        price: p.supplierPrice, currency: "GBP", timeline: daysText(snap.days), markupPct: markupFor(rules, p.supplierId, p.category),
        source: sourceOf(p.supplierId), sourceRef: null, updatedAt: new Date(Date.now() - (initial ? 60 * 60_000 * 48 : 0)).toISOString(),
        updatedVia: initial ? "system" : "supplier", updatedBy: null, pkg: snap,
      };
      st.rows.push(created);
      log(st, at(created), "created", null, created.serviceName, created.updatedVia, null);
      // The service's unpriced row gives way to the package.
      st.rows = st.rows.filter((r) => !(r.supplierId === p.supplierId && r.serviceType === p.category && !r.packageId && r.price == null && (r.updatedVia === "system" || r.updatedVia === "supplier")));
    } else if (row.pkg && JSON.stringify(row.pkg) !== JSON.stringify(snap)) {
      const changes: [keyof DRow, string, unknown, unknown][] = [];
      if (row.pkg.name !== snap.name) changes.push(["serviceName", "service_name", row.serviceName, snap.name]);
      if (row.pkg.category !== snap.category) changes.push(["serviceType", "service_type", row.serviceType, snap.category]);
      if (row.pkg.summary !== snap.summary) changes.push(["description", "description", row.description, snap.summary]);
      if (row.pkg.price !== snap.price) changes.push(["price", "price", row.price, snap.price]);
      if (row.pkg.days !== snap.days) changes.push(["timeline", "timeline", row.timeline, daysText(snap.days)]);
      for (const [key, field, before, after] of changes) {
        if (before === after) continue;
        (row as Record<string, unknown>)[key] = after;
        log(st, at(row), field, before, after, "supplier", null);
      }
      row.pkg = snap;
      row.updatedAt = new Date().toISOString();
      row.updatedVia = "supplier";
      row.updatedBy = null;
    }
  }
  for (const s of demoSupplierList()) {
    const seen = st.seen[s.id] ?? [];
    for (const c of s.categories) {
      // Only services newly added in the supplier's portal or on the Suppliers page.
      if (seen.includes(c) || st.rows.some((r) => r.supplierId === s.id && r.serviceType === c)) continue;
      const r: DRow = {
        id: uid(), supplierId: s.id, packageId: null, serviceName: c, serviceType: c, description: null, price: null, currency: "GBP", timeline: null,
        markupPct: DEFAULT_SERVICE_MARKUP, source: sourceOf(s.id), sourceRef: null,
        updatedAt: new Date(Date.now() - (initial ? 60 * 60_000 * 48 : 0)).toISOString(), updatedVia: initial ? "system" : "supplier", updatedBy: null,
      };
      st.rows.push(r);
      log(st, at(r), "created", null, r.serviceName, r.updatedVia, null);
    }
    st.seen[s.id] = [...s.categories];
  }
}

/** One history line. `serviceId` is null for the supplier's own name, email and phone. */
function log(st: DState, at: { serviceId: string | null; supplierId: string; label: string }, field: string, before: unknown, after: unknown, via: ChangeVia, by: string | null, ref: string | null = null) {
  const text = (v: unknown) => (v == null ? null : typeof v === "number" && (field === "price" || field === "markup_pct") ? v.toFixed(2) : String(v));
  st.history.push({
    id: String(++st.seq), serviceId: at.serviceId, supplierId: at.supplierId, label: at.label, field, oldValue: text(before), newValue: text(after),
    changedAt: new Date().toISOString(), changedBy: by, via, sourceRef: ref,
  });
}
/** "Supplier: service", as the row is called now; kept on the history line. */
const labelOf = (r: Pick<DRow, "supplierId" | "serviceName">) => `${supplierById(r.supplierId)?.name ?? "Removed supplier"}: ${r.serviceName}`;
const at = (r: Pick<DRow, "id" | "supplierId" | "serviceName">) => ({ serviceId: r.id, supplierId: r.supplierId, label: labelOf(r) });
const supplierLine = (supplierId: string) => ({ serviceId: null, supplierId, label: supplierById(supplierId)?.name ?? "Removed supplier" });

const state = (): DState => {
  const st = (g.__smbDemoSupplierDb ??= seed());
  st.imports ??= [];
  sync(st);
  return st;
};

const COLUMN: Partial<Record<EditableField, [keyof DRow, string]>> = {
  serviceName: ["serviceName", "service_name"],
  serviceType: ["serviceType", "service_type"],
  description: ["description", "description"],
  price: ["price", "price"],
  currency: ["currency", "currency"],
  timeline: ["timeline", "timeline"],
  markupPct: ["markupPct", "markup_pct"],
};

/** A supplier added by staff or an import: listed, but not approved, so no jobs yet (S7). */
function newSupplier(name: string): string {
  const id = `s-${crypto.randomUUID().slice(0, 8)}`;
  demoSupplierList().push({
    id, name: name.trim(), categories: [], quality: null, onTimePct: null, csat: null, jobs: 0, typicalDays: null, priceBand: null, location: null,
    notes: null, regulatedBy: null, approved: false, tier: null, suspendedAt: null, matchable: [], kpiTime: null, kpiQuality: null, kpiCost: null,
  } as Supplier);
  return id;
}

const DB_FIELD: Record<string, keyof DRow> = {
  service_name: "serviceName", service_type: "serviceType", description: "description", price: "price", currency: "currency", timeline: "timeline",
};

export function demoSupplierDb(session: Session): SupplierDbRepo {
  const by = session.email;
  const view = (st: DState, r: DRow): SupplierServiceRow => {
    const s = supplierById(r.supplierId);
    const { pkg, ...rest } = r;
    void pkg;
    return { ...structuredClone(rest), supplierName: s?.name ?? "Removed supplier", approved: Boolean(s?.approved), email: demoContactEmail(r.supplierId), phone: st.phones[r.supplierId] ?? null, customerPrice: customerPrice(r.price, r.markupPct) };
  };
  const find = (st: DState, id: string) => st.rows.find((r) => r.id === id) ?? (() => { throw new ActionError("That row no longer exists. Reload the page."); })();
  const touch = (r: DRow) => {
    r.updatedAt = new Date().toISOString();
    r.updatedVia = "staff";
    r.updatedBy = by;
  };
  /** A service type means the supplier offers it (and needs its documents). */
  const offer = (st: DState, supplierId: string, type: string | null) => {
    const s = supplierById(supplierId);
    if (s && type && !s.categories.includes(type)) {
      s.categories.push(type);
      // From a row, so no new row for it (like smb.row_sync in the database).
      st.seen[supplierId] = [...(st.seen[supplierId] ?? []), type];
    }
  };
  const supplierEntries = (st: DState, supplierId: string) => st.history.filter((h) => h.serviceId === null && h.supplierId === supplierId);

  return {
    async list() {
      const st = state();
      return st.rows.map((r) => view(st, r));
    },
    async get(id) {
      const st = state();
      const r = st.rows.find((x) => x.id === id);
      return r ? view(st, r) : null;
    },
    async history(id) {
      const st = state();
      const own = st.history.filter((h) => h.serviceId === id);
      const supplierId = st.rows.find((r) => r.id === id)?.supplierId ?? own[0]?.supplierId;
      const all = [...own, ...(supplierId ? supplierEntries(st, supplierId) : [])];
      return structuredClone(all.sort((a, b) => b.changedAt.localeCompare(a.changedAt) || Number(b.id) - Number(a.id)));
    },
    async suppliers() {
      return demoSupplierList().map((s) => ({ id: s.id, name: s.name })).sort((a, b) => a.name.localeCompare(b.name));
    },
    async updateCell(id, field, value) {
      const st = state();
      const r = find(st, id);
      if (field === "supplierName") {
        const s = supplierById(r.supplierId);
        if (!s || s.name === value) return;
        log(st, supplierLine(s.id), "supplier_name", s.name, value, "staff", by);
        s.name = String(value);
        return;
      }
      if (field === "email" || field === "phone") {
        const before = field === "email" ? demoContactEmail(r.supplierId) : (st.phones[r.supplierId] ?? null);
        if (before === value) return;
        log(st, supplierLine(r.supplierId), field, before, value, "staff", by);
        if (field === "email") demoUpdateContactEmail(r.supplierId, value as string | null);
        else st.phones[r.supplierId] = value as string | null;
        return;
      }
      const [key, column] = COLUMN[field]!;
      if (r[key] === value) return;
      log(st, at(r), column, r[key], value, "staff", by);
      (r as Record<string, unknown>)[key] = value;
      touch(r);
      if (field === "serviceType") offer(st, r.supplierId, value as string | null);
    },
    async add(s: NewService) {
      const st = state();
      let supplierId = s.supplierId;
      if (supplierId) {
        if (!supplierById(supplierId)) throw new ActionError("That supplier no longer exists. Reload the page.");
      } else {
        if (!s.newSupplier?.trim()) throw new ActionError("Give the new supplier a name.");
        supplierId = newSupplier(s.newSupplier);
      }
      if (s.email) demoUpdateContactEmail(supplierId, s.email);
      if (s.phone) st.phones[supplierId] = s.phone;
      const r: DRow = {
        id: uid(), supplierId, packageId: null, serviceName: s.serviceName, serviceType: s.serviceType, description: s.description, price: s.price,
        currency: s.currency, timeline: s.timeline, markupPct: s.markupPct, source: "staff", sourceRef: null,
        updatedAt: new Date().toISOString(), updatedVia: "staff", updatedBy: by,
      };
      st.rows.push(r);
      log(st, at(r), "created", null, r.serviceName, "staff", by);
      offer(st, supplierId, s.serviceType);
      return r.id;
    },
    async remove(id) {
      const st = state();
      const r = find(st, id);
      st.rows = st.rows.filter((x) => x.id !== id);
      log(st, at(r), "removed", r.serviceName, null, "staff", by);
    },

    // ---------- file imports: what staff_import_supplier_rows() does in the database ----------
    async startImport(file) {
      const st = state();
      const id = `imp-${crypto.randomUUID().slice(0, 8)}`;
      st.imports.unshift({
        id, fileName: file.fileName, fileType: file.fileType, sizeBytes: file.sizeBytes, readBy: null, status: "uploaded", rowsFound: null,
        rowsAdded: null, rowsUpdated: null, createdAt: new Date().toISOString(), createdBy: by, importedAt: null, bytes: null,
      });
      return { id, uploadUrl: null };
    },
    async putImportFile(id, bytes) {
      findImport(state(), id).bytes = bytes;
    },
    async importFile(id) {
      const imp = findImport(state(), id);
      if (!imp.bytes) throw new ActionError("The file didn’t finish uploading. Try again.");
      return { record: recordOf(imp), bytes: imp.bytes };
    },
    async recordPreview(id, p) {
      const imp = findImport(state(), id);
      if (imp.status === "imported") return;
      Object.assign(imp, { status: "previewed", readBy: p.readBy, rowsFound: p.rowsFound, extracted: structuredClone(p.extracted) });
    },
    async getImport(id) {
      const imp = state().imports.find((i) => i.id === id);
      return imp ? recordOf(imp) : null;
    },
    async listImports() {
      return state().imports.slice(0, 20).map(recordOf);
    },
    async saveImport(id, items: SaveItem[]): Promise<ImportResult> {
      const st = state();
      const imp = findImport(st, id);
      if (imp.status === "imported") throw new ActionError("This file has already been imported.");
      if (!items.length) throw new ActionError("Tick at least one row to import.");
      const ref = imp.fileName;
      const created = new Map<string, string>();
      const result: ImportResult = { added: 0, updated: 0, skipped: [] };
      const contact = (supplierId: string, email: string | null, phone: string | null) => {
        const e = email?.trim() || null;
        const p = phone?.trim() || null;
        if (e && e !== demoContactEmail(supplierId)) {
          log(st, supplierLine(supplierId), "email", demoContactEmail(supplierId), e, "import", by, ref);
          demoUpdateContactEmail(supplierId, e);
        }
        if (p && p !== (st.phones[supplierId] ?? null)) {
          log(st, supplierLine(supplierId), "phone", st.phones[supplierId] ?? null, p, "import", by, ref);
          st.phones[supplierId] = p;
        }
      };
      items.forEach((item, i) => {
        if (item.action === "add") {
          let supplierId = item.supplier_id;
          if (!supplierId) {
            const key = (item.new_supplier ?? "").trim().toLowerCase();
            if (!key) throw new ActionError("A ticked row has a value the table can’t take, so nothing was imported. Check the rows and try again.");
            supplierId = created.get(key) ?? newSupplier(item.new_supplier!);
            created.set(key, supplierId);
          } else if (!supplierById(supplierId)) throw new ActionError("A ticked row has a value the table can’t take, so nothing was imported. Check the rows and try again.");
          contact(supplierId, item.email, item.phone);
          const v = item.service as Record<string, string | number | null>;
          const r: DRow = {
            id: uid(), supplierId, packageId: null, serviceName: String(v.service_name), serviceType: (v.service_type as string | null) || null,
            description: (v.description as string | null) || null, price: v.price == null ? null : Number(v.price), currency: String(v.currency ?? "GBP"),
            timeline: (v.timeline as string | null) || null, markupPct: Number(v.markup_pct ?? DEFAULT_SERVICE_MARKUP), source: "file_import", sourceRef: ref,
            sourceImport: id, updatedAt: new Date().toISOString(), updatedVia: "import", updatedBy: by,
          };
          st.rows.push(r);
          log(st, at(r), "created", null, r.serviceName, "import", by, ref);
          offer(st, supplierId, r.serviceType);
          result.added++;
        } else {
          const r = st.rows.find((x) => x.id === item.service_id);
          if (!r) return void result.skipped.push({ row: i + 1, reason: "removed" });
          if (r.packageId) return void result.skipped.push({ row: i + 1, reason: "supplier_managed" });
          if (r.updatedAt !== item.stamp) return void result.skipped.push({ row: i + 1, reason: "changed" });
          let changed = false;
          for (const [col, value] of Object.entries(item.fields)) {
            const key = DB_FIELD[col];
            if (!key || r[key] === value) continue;
            log(st, at(r), col, r[key], value, "import", by, ref);
            (r as Record<string, unknown>)[key] = value;
            changed = true;
          }
          if (changed) Object.assign(r, { updatedAt: new Date().toISOString(), updatedVia: "import", updatedBy: by });
          contact(r.supplierId, item.email, item.phone);
          offer(st, r.supplierId, r.serviceType);
          result.updated++;
        }
      });
      Object.assign(imp, { status: "imported", rowsAdded: result.added, rowsUpdated: result.updated, importedAt: new Date().toISOString() });
      return result;
    },
    async importFileUrl() {
      return null;
    },
  };
}

const findImport = (st: DState, id: string) => st.imports.find((i) => i.id === id) ?? (() => { throw new ActionError("That import no longer exists. Start again."); })();
const recordOf = (imp: DState["imports"][number]): ImportRecord => {
  const { bytes, extracted, ...rec } = imp;
  void bytes;
  void extracted;
  return { ...rec };
};

/** Demo mode only: the uploaded file, for the download link. */
export function demoImportFile(id: string): { name: string; bytes: Buffer } | null {
  const imp = g.__smbDemoSupplierDb?.imports?.find((i) => i.id === id);
  return imp?.bytes ? { name: imp.fileName, bytes: imp.bytes } : null;
}
