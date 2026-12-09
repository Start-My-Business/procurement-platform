"use server";
// Every function here can be called directly over the network, so each one works out whose
// roadmap it is (a signed-in business, or a signed-out visitor's cookie) and validates its input.
// In Supabase, row-level security checks again that the business is the caller's own.
import { createHash } from "node:crypto";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod/v4";
import type { FormState } from "@/components/action-form";
import { callerHash } from "@/lib/audit/visitor";
import { ActionError } from "@/lib/procurement/errors";
import { stageAdvice, type Advice } from "@/lib/toolkit/ai";
import { choose, cleanChecks, effectiveChecks, isValidChoice, neighbours, stageById, startStage, STAGES, type Choices } from "@/lib/toolkit/domain";
import { ProfileSchema, type Journey } from "@/lib/toolkit/repo";
import { claimVisitorJourney, toolkit, type Toolkit } from "@/lib/toolkit/visitor";

async function mine(): Promise<{ tk: Toolkit; journey: Journey }> {
  const tk = await toolkit();
  if (tk.notForYou) throw new ActionError("The startup toolkit is for businesses. Switch to your business account to use it.");
  if (!tk.journey) throw new ActionError("Your roadmap has expired. Start again.");
  return { tk, journey: tk.journey };
}
async function attempt(fn: () => Promise<void | string>): Promise<FormState> {
  try {
    const ok = await fn();
    refresh();
    return ok ? { ok } : {};
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
}
const stage = z.string().max(20).refine((id) => Boolean(stageById(id)), "That stage doesn’t exist.");

// ---------- onboarding ----------
export async function startJourneyAction(_: FormState, form: FormData): Promise<FormState> {
  const p = ProfileSchema.safeParse({
    idea: form.get("idea") ?? "",
    sector: form.get("sector") ?? "",
    start: form.get("start") ?? "idea",
    employees: form.get("employees") ?? "no",
    vat: form.get("vat") ?? "no",
  });
  if (!p.success) return { error: "Please add your business idea and pick a sector." };
  const tk = await toolkit();
  if (tk.notForYou) return { error: "The startup toolkit is for businesses. Switch to your business account to use it." };
  if (tk.journey) await tk.reset(); // starting again: no ticks carried over from the old roadmap
  // A business that's already registered has done the Foundation and Formation basics it skips.
  const first = startStage(p.data.start);
  const skipped = STAGES.slice(0, STAGES.findIndex((s) => s.id === first)).filter((s) => !s.decision);
  await tk.save({
    profile: p.data,
    choices: {},
    currentStage: first,
    progress: Object.fromEntries(skipped.map((s) => [s.id, { checks: [], done: true }])),
  });
  redirect("/toolkit");
}

export async function resetJourneyAction(): Promise<void> {
  const tk = await toolkit();
  if (!tk.notForYou) await tk.reset();
  redirect("/toolkit");
}

/** A signed-in business opening the toolkit with a roadmap they built before signing up. */
export async function claimJourneyAction(): Promise<void> {
  const tk = await toolkit();
  if (tk.session && !tk.notForYou && !tk.journey) await claimVisitorJourney(tk.session);
  refresh();
}

// ---------- decisions ----------
export async function chooseAction(_: FormState, form: FormData): Promise<FormState> {
  const p = z.object({ field: z.enum(["structure", "jurisdiction"]), value: z.string().max(20) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: "Pick one of the options." };
  const { field, value } = p.data;
  if (value && !isValidChoice(field, value)) return { error: "Pick one of the options." };
  const result = await attempt(async () => {
    const { tk, journey } = await mine();
    const choices: Choices = choose(journey.choices, field, value || null);
    if (value && field === "jurisdiction" && !(choices.structure === "limited" || choices.structure === "llp")) throw new ActionError("Choose a limited company or LLP first.");
    const sid = field; // the decision's stage has the same id as its field
    const progress = { ...journey.progress };
    const cur = progress[sid] ?? { checks: [], done: false };
    // "Structure chosen" / "Jurisdiction chosen" is the first check on each decision stage.
    progress[sid] = { ...cur, checks: cleanChecks(stageById(sid)!, value ? [...cur.checks, 0] : cur.checks.filter((i) => i !== 0)), done: value ? cur.done : false };
    await tk.save({ ...journey, choices, progress, currentStage: sid });
  });
  if (result.error) return result;
  redirect(`/toolkit?stage=${field}`);
}

// ---------- checklist and completion ----------
export async function toggleCheckAction(stageId: string, index: number, on: boolean): Promise<{ error?: string }> {
  const p = z.object({ stageId: stage, index: z.number().int().min(0).max(19), on: z.boolean() }).safeParse({ stageId, index, on });
  if (!p.success) return { error: "That item doesn’t exist." };
  const r = await attempt(async () => {
    const { tk, journey } = await mine();
    const s = stageById(p.data.stageId)!;
    const cur = journey.progress[s.id] ?? { checks: [], done: false };
    const checks = cleanChecks(s, p.data.on ? [...cur.checks, p.data.index] : cur.checks.filter((i) => i !== p.data.index));
    await tk.save({ ...journey, currentStage: s.id, progress: { ...journey.progress, [s.id]: { checks, done: p.data.on ? cur.done : false } } });
  });
  return r.error ? { error: r.error } : {};
}

export async function markStageAction(_: FormState, form: FormData): Promise<FormState> {
  const p = z.object({ stageId: stage, done: z.enum(["yes", "no"]) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: "That stage doesn’t exist." };
  let next: string | null = null;
  const r = await attempt(async () => {
    const { tk, journey } = await mine();
    const s = stageById(p.data.stageId)!;
    const done = p.data.done === "yes";
    if (done && s.decision && !journey.choices[s.decision.field]) throw new ActionError("Make your choice above before you mark this stage complete.");
    const cur = journey.progress[s.id] ?? { checks: [], done: false };
    next = done ? (neighbours(journey.choices, s.id).next?.id ?? null) : null;
    await tk.save({ ...journey, currentStage: next ?? s.id, progress: { ...journey.progress, [s.id]: { ...cur, done } } });
  });
  if (r.error || !next) return r;
  redirect(`/toolkit?stage=${next}`);
}

// ---------- advice ----------
export async function adviceAction(stageId: string): Promise<Advice | { error: string }> {
  const p = stage.safeParse(stageId);
  if (!p.success) return { error: "That stage doesn’t exist." };
  try {
    const { tk, journey } = await mine();
    const s = stageById(p.data)!;
    const caller = tk.session ? createHash("sha256").update(`smb-toolkit:${tk.session.orgId}`).digest("hex") : await callerHash();
    return await stageAdvice(s, journey.profile, journey.choices, effectiveChecks(s, journey.progress, tk.links), caller);
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
}
