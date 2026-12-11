import "server-only";
// Data for the staff supplier table (stage U1). A Supabase implementation (below) and a demo one
// (demo-store.ts) that applies the same rules. In Supabase, row-level security keeps both tables
// staff-only and triggers write the history (supabase/migrations/20261218000000_supplier_database.sql).
import { isDemoMode } from "@/lib/env";
import { ActionError } from "@/lib/procurement/errors";
import type { Session } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { demoSupplierDb } from "./demo-store";
import type { ChangeVia, EditableField, HistoryEntry, SupplierServiceRow, SupplierSource } from "./domain";
import { storageName, type FileKind, type SaveItem, type SkipReason } from "./import";

export type NewService = {
  /** An existing supplier, or null to create one called `newSupplier` (not approved). */
  supplierId: string | null;
  newSupplier: string | null;
  email: string | null;
  phone: string | null;
  serviceName: string;
  serviceType: string | null;
  description: string | null;
  price: number | null;
  currency: string;
  timeline: string | null;
  markupPct: number;
};

/** An uploaded file (stage U2). */
export type ImportRecord = {
  id: string;
  fileName: string;
  fileType: FileKind | null;
  sizeBytes: number | null;
  readBy: "rules" | "claude" | null;
  status: "uploaded" | "previewed" | "imported";
  rowsFound: number | null;
  rowsAdded: number | null;
  rowsUpdated: number | null;
  createdAt: string;
  createdBy: string | null;
  importedAt: string | null;
};
export type ImportResult = { added: number; updated: number; skipped: { row: number; reason: SkipReason }[] };

export interface SupplierDbRepo {
  list(): Promise<SupplierServiceRow[]>;
  get(id: string): Promise<SupplierServiceRow | null>;
  /** The row's changes and its supplier's name, email and phone changes, newest first. */
  history(id: string): Promise<HistoryEntry[]>;
  suppliers(): Promise<{ id: string; name: string }[]>;
  updateCell(id: string, field: EditableField, value: string | number | null): Promise<void>;
  add(s: NewService): Promise<string>;
  remove(id: string): Promise<void>;

  // ---------- file imports (stage U2) ----------
  /** Record a file about to be uploaded. In Supabase the browser then uploads it straight to `uploadUrl`. */
  startImport(f: { fileName: string; fileType: FileKind; sizeBytes: number }): Promise<{ id: string; uploadUrl: string | null }>;
  /** Demo mode only: there's no file storage, so the file comes with the form. */
  putImportFile(id: string, bytes: Buffer): Promise<void>;
  /** The import and its uploaded file. */
  importFile(id: string): Promise<{ record: ImportRecord; bytes: Buffer }>;
  recordPreview(id: string, p: { readBy: "rules" | "claude"; rowsFound: number; extracted: unknown }): Promise<void>;
  getImport(id: string): Promise<ImportRecord | null>;
  listImports(): Promise<ImportRecord[]>;
  /** Save the ticked rows in one go (staff_import_supplier_rows). */
  saveImport(id: string, items: SaveItem[]): Promise<ImportResult>;
  /** A short-lived link to download the original file, or null in demo mode. */
  importFileUrl(id: string): Promise<string | null>;
}

/** Staff only: callers pass the session from requireStaff(). */
export async function getSupplierDbRepo(session: Session): Promise<SupplierDbRepo> {
  if (session.orgType !== "smb") throw new ActionError("Only SMB staff can use the supplier table.");
  return isDemoMode ? demoSupplierDb(session) : supabaseSupplierDb();
}

// ---------- Supabase ----------
const ROW_COLUMNS: Partial<Record<EditableField, string>> = {
  serviceName: "service_name",
  serviceType: "service_type",
  description: "description",
  price: "price",
  currency: "currency",
  timeline: "timeline",
  markupPct: "markup_pct",
};

type DbRow = {
  id: string;
  supplier_id: string;
  package_id: string | null;
  service_name: string;
  service_type: string | null;
  description: string | null;
  price: number | string | null;
  currency: string;
  timeline: string | null;
  markup_pct: number | string;
  customer_price: number | string | null;
  source: SupplierSource;
  source_ref: string | null;
  updated_at: string;
  updated_by: string | null;
  updated_via: ChangeVia;
  source_import: string | null;
  suppliers: { name: string; approved: boolean; supplier_private: { contact_email: string | null; phone: string | null } | { contact_email: string | null; phone: string | null }[] | null } | null;
};
const SELECT = "*, suppliers!inner(name, approved, supplier_private(contact_email, phone))";

const num = (v: number | string | null) => (v == null ? null : Number(v));
const firstOf = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

function toRow(r: DbRow, names: Map<string, string>): SupplierServiceRow {
  const priv = firstOf(r.suppliers?.supplier_private);
  return {
    id: r.id,
    supplierId: r.supplier_id,
    supplierName: r.suppliers?.name ?? "Unknown supplier",
    approved: Boolean(r.suppliers?.approved),
    email: priv?.contact_email ?? null,
    phone: priv?.phone ?? null,
    serviceName: r.service_name,
    serviceType: r.service_type,
    description: r.description,
    price: num(r.price),
    currency: r.currency,
    timeline: r.timeline,
    markupPct: Number(r.markup_pct),
    customerPrice: num(r.customer_price),
    source: r.source,
    sourceRef: r.source_ref,
    sourceImport: r.source_import,
    packageId: r.package_id,
    updatedAt: r.updated_at,
    updatedVia: r.updated_via,
    updatedBy: r.updated_by ? (names.get(r.updated_by) ?? null) : null,
  };
}

function supabaseSupplierDb(): SupplierDbRepo {
  const check = <T,>(r: { data: T | null; error: { message: string } | null }): T => {
    if (r.error) throw new Error(r.error.message);
    return r.data as T;
  };
  const db = createClient();
  /** Staff can read every profile: show a name, or the email if there isn't one. */
  const namesOf = async (ids: (string | null)[]) => {
    const want = [...new Set(ids.filter((x): x is string => Boolean(x)))];
    if (!want.length) return new Map<string, string>();
    const rows = check(await (await db).from("profiles").select("id, email, full_name").in("id", want)) as { id: string; email: string | null; full_name: string | null }[];
    return new Map(rows.map((p) => [p.id, p.full_name || p.email || "Someone"]));
  };
  const supplierOf = async (id: string) => {
    const r = check(await (await db).from("supplier_services").select("supplier_id").eq("id", id).maybeSingle()) as { supplier_id: string } | null;
    if (!r) throw new ActionError("That row no longer exists. Reload the page.");
    return r.supplier_id;
  };

  return {
    async list() {
      const rows = check(await (await db).from("supplier_services").select(SELECT).order("updated_at", { ascending: false }).limit(5000)) as DbRow[];
      const names = await namesOf(rows.map((r) => r.updated_by));
      return rows.map((r) => toRow(r, names));
    },
    async get(id) {
      const r = check(await (await db).from("supplier_services").select(SELECT).eq("id", id).maybeSingle()) as DbRow | null;
      return r ? toRow(r, await namesOf([r.updated_by])) : null;
    },
    async history(id) {
      const c = await db;
      const own = check(await c.from("supplier_service_history").select("*").eq("service_id", id).order("changed_at", { ascending: false }).limit(500)) as HistoryRow[];
      const supplierId = own[0]?.supplier_id ?? (check(await c.from("supplier_services").select("supplier_id").eq("id", id).maybeSingle()) as { supplier_id: string } | null)?.supplier_id;
      const contact = supplierId
        ? (check(await c.from("supplier_service_history").select("*").is("service_id", null).eq("supplier_id", supplierId).order("changed_at", { ascending: false }).limit(200)) as HistoryRow[])
        : [];
      const all = [...own, ...contact].sort((a, b) => b.changed_at.localeCompare(a.changed_at) || Number(b.id) - Number(a.id));
      const names = await namesOf(all.map((h) => h.changed_by));
      return all.map((h) => ({
        id: String(h.id),
        serviceId: h.service_id,
        supplierId: h.supplier_id,
        label: h.service_label,
        field: h.field,
        oldValue: h.old_value,
        newValue: h.new_value,
        changedAt: h.changed_at,
        changedBy: h.changed_by ? (names.get(h.changed_by) ?? null) : null,
        via: h.via,
        sourceRef: h.source_ref,
      }));
    },
    async suppliers() {
      return check(await (await db).from("suppliers").select("id, name").order("name")) as { id: string; name: string }[];
    },
    async updateCell(id, field, value) {
      const c = await db;
      if (field === "supplierName") {
        const sid = await supplierOf(id);
        check(await c.from("suppliers").update({ name: value }).eq("id", sid).select("id"));
      } else if (field === "email" || field === "phone") {
        const sid = await supplierOf(id);
        check(await c.from("supplier_private").update(field === "email" ? { contact_email: value } : { phone: value }).eq("supplier_id", sid).select("supplier_id"));
      } else {
        const done = check(await c.from("supplier_services").update({ [ROW_COLUMNS[field]!]: value }).eq("id", id).select("id")) as { id: string }[];
        if (!done.length) throw new ActionError("That row no longer exists. Reload the page.");
      }
    },
    async add(s) {
      const r = await (await db).rpc("staff_add_supplier_service", {
        sup: s.supplierId,
        new_supplier: s.newSupplier,
        email_in: s.email,
        phone_in: s.phone,
        svc: {
          service_name: s.serviceName,
          service_type: s.serviceType,
          description: s.description,
          price: s.price,
          currency: s.currency,
          timeline: s.timeline,
          markup_pct: s.markupPct,
        },
      });
      if (r.error) {
        if (/Give the supplier a name|Supplier not found/.test(r.error.message)) throw new ActionError(r.error.message.includes("name") ? "Give the new supplier a name." : "That supplier no longer exists. Reload the page.");
        throw new Error(r.error.message);
      }
      return r.data as string;
    },
    async remove(id) {
      const done = check(await (await db).from("supplier_services").delete().eq("id", id).select("id")) as { id: string }[];
      if (!done.length) throw new ActionError("That row no longer exists. Reload the page.");
    },

    // ---------- file imports ----------
    async startImport(file) {
      const c = await db;
      const rec = check(await c.from("supplier_imports").insert({ file_name: file.fileName, file_type: file.fileType, size_bytes: file.sizeBytes }).select("id").single()) as { id: string };
      const path = `${rec.id}/${storageName(file.fileName)}`;
      check(await c.from("supplier_imports").update({ file_path: path }).eq("id", rec.id).select("id"));
      const up = await c.storage.from(BUCKET).createSignedUploadUrl(path);
      if (up.error || !up.data) throw new Error(up.error?.message ?? "No upload link");
      return { id: rec.id, uploadUrl: up.data.signedUrl };
    },
    async putImportFile() {
      throw new Error("Files go straight to storage outside demo mode.");
    },
    async importFile(id) {
      const c = await db;
      const r = check(await c.from("supplier_imports").select(IMPORT_COLUMNS + ", file_path").eq("id", id).maybeSingle()) as (ImportDbRow & { file_path: string | null }) | null;
      if (!r) throw new ActionError("That import no longer exists. Start again.");
      if (!r.file_path) throw new ActionError("The file didn’t finish uploading. Try again.");
      const dl = await c.storage.from(BUCKET).download(r.file_path);
      if (dl.error || !dl.data) throw new ActionError("The file didn’t finish uploading. Try again.");
      return { record: toImport(r, await namesOf([r.created_by])), bytes: Buffer.from(await dl.data.arrayBuffer()) };
    },
    async recordPreview(id, p) {
      check(await (await db).from("supplier_imports").update({ status: "previewed", read_by: p.readBy, rows_found: p.rowsFound, extracted: p.extracted }).eq("id", id).neq("status", "imported").select("id"));
    },
    async getImport(id) {
      const r = check(await (await db).from("supplier_imports").select(IMPORT_COLUMNS).eq("id", id).maybeSingle()) as ImportDbRow | null;
      return r ? toImport(r, await namesOf([r.created_by])) : null;
    },
    async listImports() {
      const rows = check(await (await db).from("supplier_imports").select(IMPORT_COLUMNS).order("created_at", { ascending: false }).limit(20)) as ImportDbRow[];
      const names = await namesOf(rows.map((r) => r.created_by));
      return rows.map((r) => toImport(r, names));
    },
    async saveImport(id, items) {
      const r = await (await db).rpc("staff_import_supplier_rows", { import_id: id, rows: items });
      if (r.error) {
        if (/already been imported/.test(r.error.message)) throw new ActionError("This file has already been imported.");
        if (/Tick at least one row/.test(r.error.message)) throw new ActionError("Tick at least one row to import.");
        if (/check constraint|give the supplier a name|no longer exists/i.test(r.error.message)) throw new ActionError("A ticked row has a value the table can’t take, so nothing was imported. Check the rows and try again.");
        throw new Error(r.error.message);
      }
      return r.data as ImportResult;
    },
    async importFileUrl(id) {
      const c = await db;
      const r = check(await c.from("supplier_imports").select("file_path").eq("id", id).maybeSingle()) as { file_path: string | null } | null;
      if (!r?.file_path) return null;
      const s = await c.storage.from(BUCKET).createSignedUrl(r.file_path, 60, { download: true });
      return s.data?.signedUrl ?? null;
    },
  };
}

const BUCKET = "supplier-imports";
const IMPORT_COLUMNS = "id, file_name, file_type, size_bytes, read_by, status, rows_found, rows_added, rows_updated, created_at, created_by, imported_at";
type ImportDbRow = {
  id: string; file_name: string; file_type: FileKind | null; size_bytes: number | null; read_by: "rules" | "claude" | null; status: ImportRecord["status"];
  rows_found: number | null; rows_added: number | null; rows_updated: number | null; created_at: string; created_by: string | null; imported_at: string | null;
};
const toImport = (r: ImportDbRow, names: Map<string, string>): ImportRecord => ({
  id: r.id, fileName: r.file_name, fileType: r.file_type, sizeBytes: r.size_bytes, readBy: r.read_by, status: r.status,
  rowsFound: r.rows_found, rowsAdded: r.rows_added, rowsUpdated: r.rows_updated, createdAt: r.created_at,
  createdBy: r.created_by ? (names.get(r.created_by) ?? null) : null, importedAt: r.imported_at,
});

type HistoryRow = {
  id: number | string;
  service_id: string | null;
  supplier_id: string | null;
  service_label: string | null;
  field: string;
  old_value: string | null;
  new_value: string | null;
  changed_at: string;
  changed_by: string | null;
  via: ChangeVia;
  source_ref: string | null;
};
