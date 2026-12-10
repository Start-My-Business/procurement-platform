"use server";
// Every function here can be called directly over the network, so each one works out whose
// concierge it is (a signed-in business, or a signed-out visitor by their browser key) and checks
// what it's sent. The conversation only moves on by answering the question it's actually on.
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod/v4";
import type { FormState } from "@/components/action-form";
import { MAX_TASKS, MAX_TURNS, TASK_CATEGORIES, addTasks, fits, goalFromText, pickFromText, replay, type RealGoal, type Stage, type Turn } from "@/lib/concierge/domain";
import { emptyPlan, type Plan } from "@/lib/concierge/repo";
import { REPORTS_PER_HOUR, conciergeViewer, goalForText, newTaskId, writeReport } from "@/lib/concierge/run";
import { ActionError } from "@/lib/procurement/errors";

async function mine(create = false) {
  const v = await conciergeViewer({ create });
  if (v.notForYou) throw new ActionError("The concierge is for businesses. Switch to your business account to use it.");
  if (!v.repo || !v.owner) throw new ActionError("Your session has expired. Start again.");
  return { repo: v.repo, owner: v.owner };
}
const fail = (e: unknown): FormState => {
  if (e instanceof ActionError) return { error: e.message };
  throw e;
};

export async function answerAction(_: FormState, form: FormData): Promise<FormState> {
  const p = z
    .object({ q: z.string().min(1).max(30), v: z.string().max(500).optional(), text: z.string().max(2000).optional() })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: "Pick an answer, or type one." };
  try {
    const { repo, owner } = await mine(true);
    let plan: Plan = (await repo.get()) ?? emptyPlan();
    const before = replay(plan.turns);
    const q = before.question;
    // Already answered (a double click, or another tab): just show where things are.
    if (!q || q.id !== p.data.q) {
      refresh();
      return {};
    }
    if (plan.turns.length >= MAX_TURNS) return { error: "This conversation is full. Start over to begin a new one." };

    let turn: Turn;
    const text = p.data.text?.trim() ?? "";
    if (p.data.v) {
      const opt = p.data.v === "none" && q.skip ? { value: "none", label: q.skip } : q.options?.find((o) => o.value === p.data.v);
      if (!opt) return { error: "Choose one of the answers." };
      turn = { q: q.id, v: opt.value, label: opt.label };
    } else if (!text) {
      return { error: q.options ? "Pick one of the answers, or tell me in your own words." : "Type your answer first." };
    } else if (text.length > (q.id === "name" ? 160 : 500)) {
      return { error: `Keep it under ${q.id === "name" ? 160 : 500} characters.` };
    } else if (q.id === "goal") {
      const pool = (q.options ?? []).map((o) => o.value as RealGoal);
      // Only ask Claude (which counts towards the hourly limit) when the words don't decide it.
      const goal = goalFromText(text, pool) ?? (await goalForText(text, before.answers.stage as Stage, pool, await repo.underLimit(REPORTS_PER_HOUR)));
      turn = { q: q.id, v: goal, label: text };
    } else {
      const pick = pickFromText(q, text);
      if (pick) turn = { q: q.id, v: pick.value, label: text };
      else if (fits(q, text)) turn = { q: q.id, v: text, label: text };
      else return { error: "Choose one of the answers." };
    }

    plan = { ...plan, turns: [...plan.turns, turn] };
    const after = replay(plan.turns);
    if (after.messages.filter((m) => m.kind === "me").length !== plan.turns.length) return { error: "That answer doesn’t fit this question. Try again." };
    for (const due of after.reports) if (!plan.reports[due.key]) plan = await writeReport(repo, owner, plan, due);
    await repo.save(plan);
  } catch (e) {
    return fail(e);
  }
  // Re-render the page in place: a redirect to the same address (with #now) wouldn't refetch it.
  refresh();
  return {};
}

export async function startOverAction(): Promise<void> {
  const v = await conciergeViewer();
  await v.repo?.reset();
  refresh();
  redirect("/concierge");
}

// ---------- the plan ----------
const taskId = z.string().regex(/^[A-Za-z0-9_-]{6,40}$/);

async function changePlan(fn: (plan: Plan) => Plan | string): Promise<FormState> {
  try {
    const { repo } = await mine();
    const plan = await repo.get();
    if (!plan) return { error: "Your plan has gone. Start a new conversation." };
    const next = fn(plan);
    if (typeof next === "string") return { error: next };
    await repo.save(next);
    refresh();
    return {};
  } catch (e) {
    return fail(e);
  }
}

/** Tick a task done (or not), or star it as important. */
export async function toggleTaskAction(form: FormData): Promise<void> {
  const p = z.object({ id: taskId, field: z.enum(["done", "star"]) }).safeParse(Object.fromEntries(form));
  if (!p.success) return;
  await changePlan((plan) => ({ ...plan, tasks: plan.tasks.map((t) => (t.id === p.data.id ? { ...t, [p.data.field]: !t[p.data.field] } : t)) }));
}

export async function addTaskAction(_: FormState, form: FormData): Promise<FormState> {
  const p = z
    .object({ title: z.string().trim().min(1, "Say what the task is.").max(140, "Keep it under 140 characters."), category: z.enum(TASK_CATEGORIES, { error: "Choose a category." }) })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the task and try again." };
  const res = await changePlan((plan) => {
    if (plan.tasks.length >= MAX_TASKS) return "Your plan is full. Remove a task first.";
    const { tasks, added } = addTasks(plan.tasks, [{ category: p.data.category, title: p.data.title, quickWin: false }], null, newTaskId, new Date().toISOString());
    return added ? { ...plan, tasks } : "That task is already on your plan.";
  });
  return res.error ? res : { ok: "Added to your plan." };
}

/** Only tasks they added themselves can be removed; the rest can be ticked off. */
export async function removeTaskAction(form: FormData): Promise<void> {
  const p = taskId.safeParse(form.get("id"));
  if (!p.success) return;
  await changePlan((plan) => ({ ...plan, tasks: plan.tasks.filter((t) => !(t.id === p.data && t.goal === null && !t.requestId)) }));
}
