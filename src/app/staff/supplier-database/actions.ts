"use server";
// The staff supplier table (stage U1). Each action checks the caller is SMB staff; row-level
// security checks it again in the database, and database triggers keep the history.
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod/v4";
import type { FormState } from "@/components/action-form";
import { ActionError } from "@/lib/procurement/errors";
import { requireStaff } from "@/lib/session";
import { detectServiceType, EDITABLE, parseCell, type CellResult, type EditableField } from "@/lib/supplier-db/domain";
import { getSupplierDbRepo } from "@/lib/supplier-db/repo";

const Id = z.string().trim().min(1).max(64);

async function repo() {
  return getSupplierDbRepo(await requireStaff());
}

/** Save one edited cell. The value is checked here and again by the database. */
export async function updateCellAction(id: string, field: string, value: string): Promise<{ error?: string }> {
  const r = await repo();
  const pid = Id.safeParse(id);
  const pf = z.enum(EDITABLE).safeParse(field);
  if (!pid.success || !pf.success || typeof value !== "string" || value.length > 5000) return { error: "That change couldn’t be saved. Reload the page and try again." };
  const parsed = parseCell(pf.data as EditableField, value);
  if (!parsed.ok) return { error: parsed.error };
  try {
    await r.updateCell(pid.data, pf.data, parsed.value);
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
  refresh();
  return {};
}

const text = (max: number) => z.string().trim().max(max).optional().transform((v) => v || null);
const AddSchema = z
  .object({
    supplierId: text(64),
    newSupplier: text(120),
    email: text(200),
    phone: text(40),
    serviceName: z.string().trim().min(1, "Name the service").max(200, "Keep the service name under 200 characters"),
    serviceType: text(80),
    description: text(4000),
    price: z.string().optional().default(""),
    currency: z.string().optional().default("GBP"),
    timeline: text(120),
    markupPct: z.string().optional().default("30"),
  })
  .refine((v) => v.supplierId || v.newSupplier, { message: "Choose a supplier, or give a new supplier’s name", path: ["supplierId"] });

export async function addServiceAction(_: FormState, form: FormData): Promise<FormState> {
  const r = await repo();
  const p = AddSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the form and try again." };
  const v = p.data;
  // Each value goes through the same checks as editing a cell.
  const cells = {
    email: parseCell("email", v.email ?? ""),
    phone: parseCell("phone", v.phone ?? ""),
    price: parseCell("price", v.price),
    currency: parseCell("currency", v.currency),
    markupPct: parseCell("markupPct", v.markupPct),
    // "Detect" (blank) works it out from the service name and description; staff can change it after.
    serviceType: parseCell("serviceType", v.serviceType === "detect" ? "" : (v.serviceType ?? "")),
  };
  for (const c of Object.values(cells)) if (!c.ok) return { error: c.error };
  // Every cell passed the checks above.
  const ok = <T,>(c: CellResult) => (c.ok ? c.value : null) as T;
  const type = v.serviceType === "detect" ? detectServiceType(v.serviceName, v.description) : ok<string | null>(cells.serviceType);
  try {
    await r.add({
      supplierId: v.supplierId,
      newSupplier: v.supplierId ? null : v.newSupplier,
      email: ok<string | null>(cells.email),
      phone: ok<string | null>(cells.phone),
      serviceName: v.serviceName,
      serviceType: type,
      description: v.description,
      price: ok<number | null>(cells.price),
      currency: ok<string>(cells.currency),
      timeline: v.timeline,
      markupPct: ok<number>(cells.markupPct),
    });
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
  refresh();
  return { ok: type ? `Added. Service type: ${type}. You can change it in the table.` : "Added. No service type matched: choose one in the table." };
}

export async function removeServiceAction(_: FormState, form: FormData): Promise<FormState> {
  const r = await repo();
  const id = Id.safeParse(form.get("id"));
  if (!id.success) return { error: "That row couldn’t be found. Reload the page." };
  if (form.get("confirm") !== "yes") return { error: "Tick the box to confirm you want to remove this service." };
  try {
    await r.remove(id.data);
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
  redirect("/staff/supplier-database?removed=1");
}
