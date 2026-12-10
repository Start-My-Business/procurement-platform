import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, ButtonLink, Card, EmptyState, Field, Input, Notice, PageHeader, Select, Skeleton, cx } from "@/components/ui";
import { SMB_SITE, TASK_CATEGORIES, goalLabel, isTaskCategory, offerById, planCounts, serviceFor, viewTasks, type PlanView, type Task } from "@/lib/concierge/domain";
import { conciergeViewer } from "@/lib/concierge/run";
import { orderDetailsHref } from "@/lib/platform/domain";
import { addTaskAction, removeTaskAction, toggleTaskAction } from "../actions";
import { ConciergeTabs } from "../_components";

export const metadata: Metadata = { title: "Your plan" };

const VIEWS: { id: PlanView; label: string }[] = [
  { id: "all", label: "All tasks" },
  { id: "quick", label: "Quick wins" },
  { id: "star", label: "Important" },
  { id: "done", label: "Completed" },
];
const parseView = (v: unknown): PlanView => (v === "quick" || v === "star" || v === "done" || isTaskCategory(v) ? v : "all");
const viewHref = (v: PlanView) => (v === "all" ? "/concierge/plan" : `/concierge/plan?${new URLSearchParams({ view: v })}`);

function TaskRow({ task, signedIn, sources }: { task: Task; signedIn: boolean; sources: Record<string, string> }) {
  const offer = offerById(task.ref);
  const service = serviceFor(task);
  const fix = `/procurement/new?${new URLSearchParams({ concierge: task.id })}`;
  const more = offer && !offer.free ? offer.url : task.href;
  return (
    <li className="flex flex-wrap items-start gap-3 px-5 py-3.5">
      <form action={toggleTaskAction}>
        <input type="hidden" name="id" value={task.id} />
        <input type="hidden" name="field" value="done" />
        <button
          type="submit"
          aria-pressed={task.done}
          aria-label={task.done ? `Mark “${task.title}” as not done` : `Mark “${task.title}” as done`}
          className={cx("mt-0.5 grid size-5 place-items-center rounded-md border text-[12px]", task.done ? "border-good bg-good text-white" : "border-line hover:bg-tile")}
        >
          <span aria-hidden>{task.done ? "✓" : ""}</span>
        </button>
      </form>
      <div className="min-w-0 flex-1">
        <p className={cx("font-semibold", task.done && "text-muted line-through")}>{task.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
          <Badge>{task.category}</Badge>
          {task.quick && <Badge tone="good">Quick win</Badge>}
          <span>{sources[task.id]}</span>
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {task.requestId && signedIn ? (
          <ButtonLink href={`/procurement/requests/${task.requestId}`} variant="secondary" size="sm">
            In hand with SMB
          </ButtonLink>
        ) : offer?.free ? (
          <a href={`${SMB_SITE}${offer.url}`} target="_blank" rel="noopener noreferrer" className="rounded-full border border-line px-3 py-1.5 text-[13px] font-semibold hover:bg-tile">
            Use the free tool<span className="sr-only"> (opens in a new tab)</span> ↗
          </a>
        ) : (
          service &&
          !task.done && (
            <ButtonLink href={signedIn ? fix : orderDetailsHref(fix)} size="sm">
              Let’s fix this
            </ButtonLink>
          )
        )}
        {more && !offer?.free && (
          <a href={`${SMB_SITE}${more}`} target="_blank" rel="noopener noreferrer" className="text-[13px] font-semibold text-muted underline underline-offset-2 hover:text-ink">
            About this service<span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
        <form action={toggleTaskAction}>
          <input type="hidden" name="id" value={task.id} />
          <input type="hidden" name="field" value="star" />
          <button
            type="submit"
            aria-pressed={task.star}
            aria-label={task.star ? `Remove “${task.title}” from important` : `Mark “${task.title}” as important`}
            className={cx("rounded-full px-2 py-1 text-[16px] leading-none hover:bg-tile", task.star ? "text-warn" : "text-muted")}
          >
            <span aria-hidden>{task.star ? "★" : "☆"}</span>
          </button>
        </form>
        {task.goal === null && !task.requestId && (
          <form action={removeTaskAction}>
            <input type="hidden" name="id" value={task.id} />
            <button type="submit" className="rounded-full px-2 py-1 text-[13px] font-semibold text-muted hover:bg-tile hover:text-ink">
              Remove<span className="sr-only"> “{task.title}”</span>
            </button>
          </form>
        )}
      </div>
    </li>
  );
}

async function PlanView({ searchParams }: { searchParams: PageProps<"/concierge/plan">["searchParams"] }) {
  const view = parseView((await searchParams).view);
  const v = await conciergeViewer();
  if (v.notForYou) return <Notice>The concierge is for businesses. Switch to your business account to use it.</Notice>;
  const plan = await v.repo?.get();
  const tasks = plan?.tasks ?? [];
  const counts = planCounts(tasks);
  const list = viewTasks(tasks, view);
  const sources = Object.fromEntries(tasks.map((t) => [t.id, t.goal === null ? "Added by you" : `From: ${t.goal === "other" ? "your own goal" : goalLabel(t.goal)}`]));
  const nav = [...VIEWS.map((x) => ({ ...x, n: counts[x.id as "all" | "quick" | "star" | "done"] })), ...TASK_CATEGORIES.map((c) => ({ id: c as PlanView, label: c, n: counts.byCategory[c] }))];

  return (
    <div className="space-y-5">
      <ConciergeTabs current="plan" tasks={counts.all} reports={Object.keys(plan?.reports ?? {}).length} />
      {!tasks.length ? (
        <EmptyState
          title="Your plan is empty"
          body="Tell the concierge what you’d like to achieve and the tasks to get there land here, grouped by category."
          action={<ButtonLink href="/concierge">Talk to the concierge</ButtonLink>}
        />
      ) : (
        <div className="grid gap-5 md:grid-cols-[200px_1fr]">
          <nav aria-label="Filter tasks">
            <ul className="space-y-0.5 text-sm">
              {nav.map((x, i) => (
                <li key={x.id} className={cx(i === VIEWS.length && "mt-3 border-t border-line pt-3")}>
                  <Link
                    href={viewHref(x.id)}
                    aria-current={view === x.id ? "page" : undefined}
                    className={cx("flex items-center justify-between rounded-lg px-3 py-1.5 hover:bg-tile", view === x.id && "bg-tile font-semibold")}
                  >
                    {x.label} <span className="text-[13px] text-muted">{x.n}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <Card>
            <h2 className="border-b border-line px-5 py-3.5 text-[15px] font-semibold">{nav.find((x) => x.id === view)?.label}</h2>
            {list.length ? (
              <ul className="divide-y divide-line">
                {list.map((t) => (
                  <TaskRow key={t.id} task={t} signedIn={Boolean(v.session)} sources={sources} />
                ))}
              </ul>
            ) : (
              <p className="px-5 py-4 text-sm text-muted">{view === "done" ? "Nothing ticked off yet." : "Nothing here right now."}</p>
            )}
          </Card>
        </div>
      )}
      {plan && (
        <Card className="p-5">
          <h2 className="text-[15px] font-semibold">Add your own task</h2>
          <ActionForm action={addTaskAction} className="mt-3 grid gap-3 md:grid-cols-[1fr_200px_auto] md:items-end">
            <Field label="Task" htmlFor="title">
              <Input id="title" name="title" required maxLength={140} placeholder="e.g. Ask my accountant about VAT" />
            </Field>
            <Field label="Category" htmlFor="category">
              <Select id="category" name="category" required defaultValue={isTaskCategory(view) ? view : "Operations"}>
                {TASK_CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            </Field>
            <SubmitButton pendingLabel="Adding…">Add task</SubmitButton>
          </ActionForm>
        </Card>
      )}
      {!v.session && tasks.length > 0 && (
        <p className="text-[13px] text-muted">“Let’s fix this” asks only where to send updates about the job. Everything else stays free, with no account.</p>
      )}
    </div>
  );
}

export default function PlanPage(props: PageProps<"/concierge/plan">) {
  return (
    <>
      <PageHeader title="Your plan" sub="Every task from your reports, by category. Tick them off, do them yourself with a free tool, or let SMB handle them." />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <PlanView searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
