"use server";
// Supplier compliance actions: upload a document, accept the Code of Conduct, choose services.
// Row-level security checks the supplier only ever adds to their own record.
import { refresh } from "next/cache";
import * as z from "zod/v4";
import type { FormState } from "@/components/action-form";
import { codeWording } from "@/lib/compliance/domain";
import { getSupplierComplianceRepo, type SupplierComplianceRepo } from "@/lib/compliance/repo";
import { REQUIREMENTS, type RequirementId } from "@/lib/compliance/requirements";
import { CATEGORIES, today } from "@/lib/procurement/domain";
import { ActionError } from "@/lib/procurement/errors";
import { requireSupplier } from "@/lib/session";

const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form and try again.";
const MAX_FILE = 10 * 1024 * 1024;

async function supplier(): Promise<SupplierComplianceRepo> {
  return getSupplierComplianceRepo(await requireSupplier());
}

async function attempt(fn: () => Promise<void>, ok: string): Promise<FormState> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
  refresh();
  return { ok };
}

/** What the file really is, from its first bytes (not its name). */
function sniff(bytes: ArrayBuffer): string | null {
  const b = new Uint8Array(bytes.slice(0, 8));
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return "application/pdf";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  return null;
}

const UploadSchema = z.object({
  requirement: z.enum(Object.keys(REQUIREMENTS) as [RequirementId, ...RequirementId[]], { message: "Choose a document" }),
  value: z.string().trim().max(100).optional().transform((v) => v || null),
  cover: z.union([z.coerce.number({ message: "Enter the cover as a number" }).positive("Enter the cover shown on the certificate").max(100_000_000), z.literal("")]).optional().transform((v) => (v === "" || v == null ? null : v)),
  expiresOn: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date"), z.literal("")]).optional().transform((v) => v || null),
});

export async function uploadDocumentAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await supplier();
  const p = UploadSchema.safeParse({ requirement: form.get("requirement"), value: form.get("value") ?? undefined, cover: form.get("cover") ?? undefined, expiresOn: form.get("expiresOn") ?? undefined });
  if (!p.success) return { error: firstIssue(p.error) };
  const req = REQUIREMENTS[p.data.requirement];
  let file: { name: string; type: string; bytes: ArrayBuffer } | null = null;

  if (req.kind === "registration") {
    if (!p.data.value) return { error: "Enter the number." };
  } else {
    const f = form.get("file");
    if (!(f instanceof File) || f.size === 0) return { error: "Choose a file to upload (PDF, JPG or PNG)." };
    if (f.size > MAX_FILE) return { error: "The file must be 10 MB or smaller." };
    const bytes = await f.arrayBuffer();
    const type = sniff(bytes);
    if (!type) return { error: "That file isn’t a PDF, JPG or PNG." };
    file = { name: f.name.slice(0, 120) || "document", type, bytes };
  }
  if (req.kind === "insurance") {
    if (p.data.cover == null) return { error: "Enter the cover limit shown on the certificate." };
    if (!p.data.expiresOn) return { error: "Enter the date the policy expires." };
    if (p.data.expiresOn < today()) return { error: "That certificate has already expired. Upload the current one." };
  }
  return attempt(
    () => repo.upload({ requirement: p.data.requirement, file, value: req.kind === "registration" ? p.data.value : null, cover: req.kind === "insurance" ? p.data.cover : null, expiresOn: req.kind === "insurance" ? p.data.expiresOn : null }),
    "Uploaded. SMB will check it, usually within two working days."
  );
}

const CodeSchema = z.object({
  legalName: z.string().trim().min(2, "Enter the supplier’s legal name").max(200),
  companyNumber: z.string().trim().max(20).optional().transform((v) => v || null),
  address: z.string().trim().min(5, "Enter the registered address").max(400),
  signatoryName: z.string().trim().min(2, "Enter the name of the person signing").max(120),
  signatoryTitle: z.string().trim().min(2, "Enter their job title").max(120),
  signature: z.string().trim().min(2, "Type your full name as your signature").max(120),
  agree: z.literal("yes", { message: "Tick the box to confirm you accept the Code" }),
});

export async function acceptCodeAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await supplier();
  const p = CodeSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  if (p.data.signature.toLowerCase() !== p.data.signatoryName.toLowerCase()) return { error: "The signature must match the signatory’s name." };
  const { agree, ...c } = p.data;
  void agree;
  return attempt(() => repo.acceptCode({ ...c, wording: codeWording(c.legalName) }), "Thank you. Your acceptance of the Code of Conduct is recorded.");
}

export async function setMyServicesAction(_: FormState, form: FormData): Promise<FormState> {
  const repo = await supplier();
  const p = z
    .array(z.enum(CATEGORIES as [string, ...string[]]))
    .min(1, "Choose at least one service")
    .max(20)
    .safeParse(form.getAll("categories"));
  if (!p.success) return { error: firstIssue(p.error) };
  return attempt(() => repo.setServices(p.data), "Services saved. Your checklist below shows what each one needs.");
}
