"use server";
// Importing suppliers from a file (stage U2). Four steps, each checking the caller is SMB staff:
// 1. startImportAction records the file and, outside demo mode, gives the browser a one-time link
//    to upload it straight to storage (Vercel refuses request bodies over 4.5 MB).
// 2. readImportAction reads the file and plans each row against the supplier table. The rules go
//    first: CSV and Excel by their headings, and a PDF or email whose prices are a table with
//    headings. Claude reads the rest (photos, scans, prices written in sentences).
// 3. recheckImportAction plans again after staff edit rows in the preview.
// 4. confirmImportAction plans once more and saves the ticked rows in one transaction.
// Nothing reaches the supplier table before step 4, and the database checks it all again.
import { refresh } from "next/cache";
import * as z from "zod/v4";
import { isAiEnabled, isDemoMode } from "@/lib/env";
import { ActionError } from "@/lib/procurement/errors";
import { requireStaff } from "@/lib/session";
import { extractServices, mapColumns } from "@/lib/supplier-db/ai";
import { DEFAULT_SERVICE_MARKUP } from "@/lib/supplier-db/domain";
import {
  canImport,
  fileKind,
  findColumns,
  guessColumns,
  hasPrices,
  MAX_FILE_BYTES,
  parsePrice,
  planImport,
  rowsFromTable,
  SKIP_TEXT,
  tableSample,
  toSave,
  type Cell,
  type FileKind,
  type ImportedService,
  type TableColumns,
  type PlanKind,
  type PlannedRow,
} from "@/lib/supplier-db/import";
import { supplierFromTop, tableFromLayout, tableFromText } from "@/lib/supplier-db/layout-table";
import { readFile, type ReadFile } from "@/lib/supplier-db/read-file";
import { getSupplierDbRepo } from "@/lib/supplier-db/repo";

/** For "Reading … needs Claude". */
const KIND_PLURAL: Record<FileKind, string> = { csv: "CSV files", xlsx: "Excel files", pdf: "PDFs", docx: "Word documents", image: "photos and scans", eml: "saved emails", msg: "saved emails", text: "text files" };

/** In demo mode the file is sent with the form, which Next.js limits to about 11 MB. */
const DEMO_MAX_BYTES = 10 * 1024 * 1024;

export type ImportView = {
  importId: string;
  fileName: string;
  fileKind: FileKind;
  readBy: "rules" | "claude";
  rows: PlannedRow[];
  notes: string[];
  tooMany: boolean;
};
export type ImportState = { error?: string; view?: ImportView; done?: { added: number; updated: number; skipped: string[] } };

async function repo() {
  return getSupplierDbRepo(await requireStaff());
}
const fail = (e: unknown): ImportState => {
  if (e instanceof ActionError) return { error: e.message };
  throw e;
};

// ---------- 1. the upload ----------
const StartSchema = z.object({ fileName: z.string().trim().min(1).max(200), size: z.number().int().min(0) });

export async function startImportAction(input: { fileName: string; size: number }): Promise<{ error?: string; id?: string; uploadUrl?: string | null }> {
  const r = await repo();
  const p = StartSchema.safeParse(input);
  if (!p.success) return { error: "Choose a file to import." };
  const kind = fileKind(p.data.fileName);
  if ("error" in kind) return { error: kind.error };
  if (p.data.size === 0) return { error: "That file is empty." };
  const max = isDemoMode ? DEMO_MAX_BYTES : MAX_FILE_BYTES;
  if (p.data.size > max) return { error: `The file must be ${max / 1024 / 1024} MB or smaller.` };
  // Only a photo can't be tried without Claude: the rest may hold a table the rules can read.
  if (kind.kind === "image" && !isAiEnabled) {
    return { error: `Reading ${KIND_PLURAL[kind.kind]} needs Claude, which isn’t connected. Save the price list as Excel or CSV and import that, or add the services by hand.` };
  }
  try {
    return await r.startImport({ fileName: p.data.fileName, fileType: kind.kind, sizeBytes: p.data.size });
  } catch (e) {
    return fail(e);
  }
}

// ---------- 2. reading it ----------
const Id = z.string().trim().min(1).max(64);
const OneSupplier = z.string().trim().max(120).optional().transform((v) => v || null);

export async function readImportAction(_: ImportState, form: FormData): Promise<ImportState> {
  const r = await repo();
  const id = Id.safeParse(form.get("importId"));
  const supplierName = OneSupplier.safeParse(form.get("supplierName") ?? undefined);
  if (!id.success || !supplierName.success) return { error: "Something went wrong. Choose the file again." };
  try {
    if (isDemoMode) {
      const file = form.get("file");
      if (!(file instanceof File) || file.size === 0) return { error: "Choose a file to import." };
      if (file.size > DEMO_MAX_BYTES) return { error: "The file must be 10 MB or smaller." };
      await r.putImportFile(id.data, Buffer.from(await file.arrayBuffer()));
    }
    const { record, bytes } = await r.importFile(id.data);
    if (record.status === "imported") return { error: "This file has already been imported." };
    const kind = fileKind(record.fileName);
    if ("error" in kind) return { error: kind.error };
    const read = await readFile(kind.kind, bytes);

    let rows: ImportedService[] = [];
    let readBy: "rules" | "claude" = "rules";
    let tooMany = false;
    const notes: string[] = [];
    if (read.kind === "table") {
      const several = read.sheets.length > 1;
      for (const sheet of read.sheets) {
        if (!sheet.rows.some((row) => row.some((c) => c != null && String(c).trim() !== ""))) continue;
        // Known headings first; then Claude, from the headings and the values; then the rules again,
        // from what's in each column. Columns can be missing or in any order.
        let cols = findColumns(sheet.rows);
        let claude: Awaited<ReturnType<typeof mapColumns>> = null;
        if (!cols) {
          claude = await mapColumns(tableSample(sheet.rows));
          if (claude && claude !== "unavailable") {
            cols = claude;
            readBy = "claude";
          }
        }
        if (!cols && (cols = guessColumns(sheet.rows))) {
          notes.push(`${several ? `On “${sheet.name}”, the` : "The"} columns were worked out from what’s in them: ${columnList(sheet.rows, cols)}. Check the rows before you import them.`);
        }
        if (!cols) {
          const noPrices = !hasPrices(sheet.rows);
          const why = noPrices
            ? "No prices were found, so it doesn’t look like a supplier price list."
            : claude === "unavailable"
              ? "The columns weren’t clear, and Claude isn’t available right now to work them out."
              : "The columns weren’t clear.";
          if (several) notes.push(`The sheet “${sheet.name}” was skipped. ${why}`);
          else if (noPrices) notes.push(`No prices were found in this file, so it doesn’t look like a supplier price list. Check you chose the right file: it needs a column of prices, such as £450.`);
          else notes.push(`${why} Name the columns Supplier, Service, Price, Currency and Timeline, and try again.`);
          continue;
        }
        const got = rowsFromTable(sheet.rows, cols, { supplierName: supplierName.data });
        rows.push(...got.rows);
        tooMany ||= got.tooMany;
      }
    } else if (read.kind !== "image" && (rows = tableInText(read, supplierName.data, notes)).length) {
      readBy = "rules"; // a PDF or email with its prices in a table, read by the headings
    } else {
      const got = await extractServices(read, { fileName: record.fileName, supplierName: supplierName.data });
      if (got === "unavailable") {
        return { error: "Claude isn’t available right now, and this file’s prices aren’t in a table with headings, so it couldn’t be read. Try again later, or save the price list as Excel or CSV and import that." };
      }
      if (!got) {
        if (isAiEnabled) return { error: "Claude couldn’t read that file. Try a clearer copy, or save the price list as Excel or CSV." };
        return {
          error:
            read.kind === "pdf" && !read.items.length
              ? "This PDF is a scan, with no text in it, so it needs Claude, which isn’t connected. Save the price list as Excel or CSV, or add the services by hand."
              : "Without Claude, this file can only be read when its prices are in a table with headings such as Service and Price. Save the price list as Excel or CSV, or add the services by hand.",
        };
      }
      readBy = "claude";
      rows = got.rows;
      tooMany = got.tooMany;
      notes.push(...got.notes);
    }
    if (!rows.length) return { error: notes[0] ?? "No services with a name or a price were found in that file." };

    const planned = planImport(rows, await r.list());
    await r.recordPreview(id.data, { readBy, rowsFound: rows.length, extracted: rows });
    return { view: { importId: id.data, fileName: record.fileName, fileKind: kind.kind, readBy, rows: planned, notes, tooMany } };
  } catch (e) {
    return fail(e);
  }
}

const FIELD_WORD: Partial<Record<keyof TableColumns["map"], string>> = {
  supplierName: "the supplier",
  serviceName: "the service",
  price: "the price",
  description: "the description",
  email: "the email",
  phone: "the phone",
  timeline: "the timeline",
};

/** “Item” is the service, “Amount” the price: for the note when columns were worked out from their contents. */
function columnList(table: Cell[][], cols: TableColumns): string {
  const head = cols.headerRow >= 0 ? table[cols.headerRow] ?? [] : [];
  return (Object.entries(cols.map) as [keyof TableColumns["map"], number][])
    .filter(([f]) => FIELD_WORD[f])
    .sort((a, b) => a[1] - b[1])
    .map(([f, i]) => {
      const name = String(head[i] ?? "").trim();
      return `${name ? `“${name.slice(0, 40)}”` : `column ${i + 1}`} is ${FIELD_WORD[f]}`;
    })
    .join(", ");
}

/**
 * The services in a PDF or email whose prices are a table with headings, read without Claude. A
 * one-supplier PDF often names the supplier only at the top, so that's used (and said) when the
 * table has no supplier column and staff didn't give one. Empty when there's no such table.
 */
function tableInText(read: Exclude<ReadFile, { kind: "table" | "image" }>, supplierName: string | null, notes: string[]): ImportedService[] {
  let found: { table: Cell[][]; cols: TableColumns; above: string[] } | null;
  if (read.kind === "pdf") found = tableFromLayout(read.items);
  else {
    const table = tableFromText(read.text);
    const cols = findColumns(table);
    found = cols && cols.map.serviceName != null && cols.map.price != null ? { table, cols, above: [] } : null;
  }
  if (!found) return [];
  const top = found.cols.map.supplierName == null && !supplierName ? supplierFromTop(found.above) : null;
  const { rows } = rowsFromTable(found.table, found.cols, { supplierName: supplierName ?? top?.supplierName });
  if (!rows.length) return [];
  if (top?.supplierName) {
    notes.push(`The supplier was taken from the top of the file: “${top.supplierName}”. If that’s wrong, type the supplier’s name above and read the file again.`);
    for (const r of rows) {
      r.email ??= top.email;
      r.phone ??= top.phone;
    }
  }
  return rows;
}

// ---------- 3 and 4: what staff changed in the preview ----------
const str = (max: number) => z.string().max(max).nullable();
const ClientRow = z.object({
  line: z.number().int().min(0).max(1_000_000),
  supplierName: str(300),
  email: str(300),
  phone: str(100),
  serviceName: str(300),
  serviceType: str(100),
  description: str(5000),
  price: z.union([z.number(), z.string().max(60)]).nullable(),
  currency: str(20),
  timeline: str(300),
  unsure: z.array(z.string().max(400)).max(30),
  typeSet: z.boolean().optional(),
  tick: z.boolean(),
  /** What the preview showed, so a row whose match changed isn't saved without another look. */
  kind: z.string().max(20),
  serviceId: z.string().max(64).nullable(),
  /** The matched row's last update when staff saw it: a row changed since then is skipped, not overwritten. */
  stamp: z.string().max(64).nullable(),
});
type ClientRow = z.infer<typeof ClientRow>;
const ClientRows = z.array(ClientRow).min(1).max(2000);

async function replan(rows: ClientRow[]) {
  const r = await repo();
  const imported: ImportedService[] = rows.map((c) => {
    const price = typeof c.price === "string" ? parsePrice(c.price) : { price: c.price, currency: null, unsure: [] };
    return {
      line: c.line,
      supplierName: c.supplierName?.trim() || null,
      email: c.email?.trim() || null,
      phone: c.phone?.trim() || null,
      serviceName: c.serviceName?.trim() || null,
      serviceType: c.serviceType?.trim() || null,
      description: c.description?.trim() || null,
      price: price.price,
      currency: c.currency?.trim() || price.currency,
      timeline: c.timeline?.trim() || null,
      // The file's doubts stay; staff decide by ticking.
      unsure: [...new Set([...c.unsure.filter((u) => !/pounds \(GBP\) was assumed/.test(u)), ...price.unsure])],
      typeSet: c.typeSet,
    };
  });
  const planned = planImport(imported, await r.list());
  // Keep staff's ticks, as long as the row can still be imported.
  return { r, planned: planned.map((p, i) => ({ ...p, tick: rows[i].tick && canImport(p) })) };
}

export async function recheckImportAction(view: Omit<ImportView, "rows">, rows: unknown): Promise<ImportState> {
  const p = ClientRows.safeParse(rows);
  if (!p.success) return { error: "Something went wrong. Choose the file again." };
  try {
    const { planned } = await replan(p.data);
    return { view: { ...view, rows: planned } };
  } catch (e) {
    return fail(e);
  }
}

export async function confirmImportAction(view: Omit<ImportView, "rows">, rows: unknown): Promise<ImportState> {
  const p = ClientRows.safeParse(rows);
  const id = Id.safeParse(view?.importId);
  if (!p.success || !id.success) return { error: "Something went wrong. Choose the file again." };
  try {
    const { r, planned: fresh } = await replan(p.data);
    // Keep the timestamps from the preview staff checked, so the database skips any row changed since.
    const planned = fresh.map((row, i) => (row.serviceId && row.serviceId === p.data[i].serviceId ? { ...row, stamp: p.data[i].stamp ?? row.stamp } : row));
    const moved = planned.some((row, i) => row.tick && (row.kind !== (p.data[i].kind as PlanKind) || row.serviceId !== p.data[i].serviceId));
    if (moved) return { view: { ...view, rows: planned }, error: "Some rows match differently now. Look at them again, then import." };
    const items = toSave(planned, DEFAULT_SERVICE_MARKUP);
    if (!items.length) return { view: { ...view, rows: planned }, error: "Tick at least one row to import." };
    const result = await r.saveImport(id.data, items);
    const ticked = planned.filter((row) => row.tick && canImport(row));
    const skipped = result.skipped.map((s) => {
      const row = ticked[s.row - 1];
      return `${row ? `${row.supplierName}: ${row.serviceName}` : `Row ${s.row}`} wasn’t changed, because ${SKIP_TEXT[s.reason]}.`;
    });
    refresh();
    return { done: { added: result.added, updated: result.updated, skipped } };
  } catch (e) {
    return fail(e);
  }
}
