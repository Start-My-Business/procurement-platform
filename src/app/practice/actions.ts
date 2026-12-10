"use server";
// Accountant portal actions: import, ask for consent, run health checks, send results, remove.
// Each checks the caller belongs to a practice; the database functions check the client is
// theirs and, for health checks, that the client's own latest answer is yes.
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod/v4";
import type { FormState } from "@/components/action-form";
import { sendEmail } from "@/lib/email";
import { clientConsentRequest, clientResults } from "@/lib/email/templates";
import { getPlatformRepo } from "@/lib/platform/repo";
import { canAsk, canSend, IMPORT_MAX, parseClientCsv, planImport, toImport, topFindings } from "@/lib/practice/domain";
import { getPracticeRepo, type NewClient } from "@/lib/practice/repo";
import { clientLink, matchCompanies, newToken, runClientChecks, type PreviewRow } from "@/lib/practice/run";
import { ActionError } from "@/lib/procurement/errors";
import { requirePractice } from "@/lib/session";

const MAX_FILE_BYTES = 1024 * 1024;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------- Import ----------
export type PreviewState = FormState & { rows?: (PreviewRow & { plan: ReturnType<typeof planImport>[number]["plan"] })[]; problems?: string[]; tooMany?: boolean };

/** Step 1: read the file and show what would happen. Nothing is saved. */
export async function previewImportAction(_: PreviewState, form: FormData): Promise<PreviewState> {
  const session = await requirePractice();
  const repo = await getPracticeRepo(session);
  let text = String(form.get("csv") ?? "");
  const file = form.get("file");
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_FILE_BYTES) return { error: "The file must be 1 MB or smaller." };
    text = await file.text();
  }
  if (!text.trim()) return { error: "Choose a CSV file, or paste your client list." };
  const parsed = parseClientCsv(text);
  if (!parsed.rows.length) return { error: parsed.problems[0] ?? "We couldn't find any clients in that file.", problems: parsed.problems.slice(1) };
  const matched = await matchCompanies(parsed.rows);
  const numbers = [...new Set(matched.map((r) => r.companyNumber).filter((n): n is string => Boolean(n)))];
  const [existing, elsewhere] = await Promise.all([repo.listClients(), repo.heldElsewhere(numbers)]);
  const planned = planImport(matched, existing, elsewhere);
  return { rows: planned.map((r, i) => ({ ...matched[i], ...r })), problems: parsed.problems, tooMany: parsed.tooMany };
}

const RowSchema = z.object({
  name: z.string().trim().min(1).max(160),
  companyNumber: z.string().regex(/^([0-9]{8}|[A-Z]{2}[0-9]{6})$/).nullable(),
  contactName: z.string().trim().max(120).nullable(),
  contactEmail: z.email().max(200).nullable(),
  website: z.string().max(300).regex(/^https?:\/\//i).nullable(),
  ch: z.object({ name: z.string().max(200), status: z.string().max(60).nullable(), sample: z.boolean() }).nullable(),
});

/** Step 2: save the new clients. Duplicates are checked again against the list as it is now. */
export async function importAction(_: FormState, form: FormData): Promise<FormState> {
  const session = await requirePractice();
  const repo = await getPracticeRepo(session);
  let raw: unknown;
  try {
    raw = JSON.parse(String(form.get("rows") ?? "[]"));
  } catch {
    return { error: "Something went wrong. Check the list again." };
  }
  const p = z.array(RowSchema).max(IMPORT_MAX).safeParse(raw);
  if (!p.success) return { error: "Something went wrong. Check the list again." };
  const rows = p.data.map((r, i) => ({ ...r, line: i + 2, badNumber: null }));
  const numbers = rows.map((r) => r.companyNumber).filter((n): n is string => Boolean(n));
  const [existing, elsewhere] = await Promise.all([repo.listClients(), repo.heldElsewhere(numbers)]);
  const add: NewClient[] = toImport(planImport(rows, existing, elsewhere)).map((r) => ({
    name: r.name, companyNumber: r.companyNumber, contactName: r.contactName, contactEmail: r.contactEmail, website: r.website,
    chName: r.ch?.name ?? null, chStatus: r.ch?.status ?? null, chSample: r.ch?.sample ?? false,
  }));
  if (!add.length) return { error: "There's nobody new to add: they're all on your list already." };
  let n = 0;
  try {
    n = await repo.addClients(add);
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
  redirect(`/practice/clients?imported=${n}`);
}

// ---------- The client book: one client, or many ----------
const BulkSchema = z.object({
  do: z.enum(["ask", "check", "send"]),
  ids: z.array(z.string().trim().min(1).max(64)).min(1, "Tick at least one client.").max(500),
});

export async function bulkAction(_: FormState, form: FormData): Promise<FormState> {
  const session = await requirePractice();
  const p = BulkSchema.safeParse({ do: form.get("do"), ids: form.getAll("ids") });
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Tick at least one client." };
  const repo = await getPracticeRepo(session);
  const platform = await getPlatformRepo(session);
  const wanted = new Set(p.data.ids);
  const chosen = (await repo.listClients()).filter((c) => wanted.has(c.id));

  try {
    if (p.data.do === "check") {
      const r = await runClientChecks(session, p.data.ids);
      const skipped = [
        r.noConsent && `${plural(r.noConsent, "client hasn't", "clients haven't")} agreed`,
        r.noNumber && `${plural(r.noNumber, "client has", "clients have")} no company number`,
        r.elsewhere && `${plural(r.elsewhere, "client is", "clients are")} with another practice`,
        r.joined && `${plural(r.joined, "client has", "clients have")} joined SMB and run${r.joined === 1 ? "s" : ""} their own`,
        r.later && `${plural(r.later, "more client")} to run next (ten at a time)`,
      ].filter(Boolean);
      refresh();
      if (!r.checked.length && !r.failed.length) return { error: `No health checks were run. ${skipped.join("; ")}.` };
      return {
        ok: [`Checked ${plural(r.checked.length, "client")}.`, r.failed.length ? `Couldn't check: ${r.failed.join(", ")}.` : "", skipped.length ? `Not checked: ${skipped.join("; ")}.` : ""].filter(Boolean).join(" "),
      };
    }

    const ready = chosen.filter(p.data.do === "ask" ? canAsk : canSend);
    const left = chosen.length - ready.length;
    if (!ready.length) {
      return { error: p.data.do === "ask" ? "None of those clients can be asked: they've agreed already, have no email, or are with another practice." : "None of those clients have results to send yet." };
    }
    for (const c of ready) {
      const link = newToken();
      if (p.data.do === "ask") {
        await repo.askConsent(c.id, link.hash);
        const sent = await sendEmail(clientConsentRequest({ to: c.contactEmail!, contactName: c.contactName, client: c.name, practice: session.orgName, link: clientLink(link.token) }));
        await platform.logEvent({ entityType: "email", entityId: `consent-request:${c.id}`, action: sent.error ? "failed" : "sent", after: { to: c.contactEmail, via: sent.via } });
      } else {
        const detail = await repo.getClient(c.id);
        await repo.sendResults(c.id, link.hash);
        const sent = await sendEmail(
          clientResults({
            to: c.contactEmail!, contactName: c.contactName, client: c.name, practice: session.orgName, overall: c.audit?.overall ?? null,
            findings: topFindings(detail?.auditDetail?.findings ?? []).map((f) => f.title), link: clientLink(link.token),
          })
        );
        await platform.logEvent({ entityType: "email", entityId: `results:${c.id}`, action: sent.error ? "failed" : "sent", after: { to: c.contactEmail, via: sent.via } });
      }
    }
    refresh();
    const what = p.data.do === "ask" ? "Asked" : "Sent results to";
    return { ok: `${what} ${plural(ready.length, "client")}.${left ? ` ${plural(left, "other")} skipped: not ready for this step.` : ""}` };
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
}

export async function removeClientAction(_: FormState, form: FormData): Promise<FormState> {
  const session = await requirePractice();
  const id = z.string().trim().min(1).max(64).safeParse(form.get("id"));
  if (!id.success) return { error: "Client not found." };
  try {
    await (await getPracticeRepo(session)).removeClient(id.data);
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
  redirect("/practice/clients?removed=1");
}
