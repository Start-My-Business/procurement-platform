"use client";
import { useActionState, useOptimistic, useTransition } from "react";
import { Button, Field, Input, Notice, Select, Textarea } from "@/components/ui";
import { today, type Milestone } from "@/lib/procurement/domain";
import { completeAction, recordQuoteAction, toggleMilestoneAction, type ActionResult } from "../../actions";

/**
 * Until the supplier portal is built, the customer (or SMB staff) records quotes that
 * arrive by email. Later, suppliers will submit these themselves.
 */
export function RecordQuoteForm({ requestId, suppliers }: { requestId: string; suppliers: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(recordQuoteAction, {});
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <input type="hidden" name="requestId" value={requestId} />
      <Field label="Supplier" htmlFor="q-sup">
        <Select id="q-sup" name="supplierId" required defaultValue="">
          <option value="" disabled>Choose…</option>
          {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
      </Field>
      <Field label="Price (£)" htmlFor="q-price">
        <Input id="q-price" name="price" type="number" min={1} step="any" required />
      </Field>
      <Field label="Start" htmlFor="q-start">
        <Input id="q-start" name="startDate" type="date" required defaultValue={today()} />
      </Field>
      <Field label="Finish" htmlFor="q-finish">
        <Input id="q-finish" name="finishDate" type="date" required />
      </Field>
      <div className="flex items-end">
        <Button type="submit" variant="secondary" className="w-full" disabled={pending}>{pending ? "Saving…" : "Add quote"}</Button>
      </div>
      <div className="sm:col-span-2 lg:col-span-5">
        <Field label="Notes from the supplier" htmlFor="q-notes">
          <Input id="q-notes" name="notes" placeholder="Optional" />
        </Field>
      </div>
      {state.error && <div className="sm:col-span-2 lg:col-span-5"><Notice tone="bad">{state.error}</Notice></div>}
    </form>
  );
}

export function MilestoneList({ requestId, milestones, locked }: { requestId: string; milestones: Milestone[]; locked: boolean }) {
  const [items, setOptimistic] = useOptimistic(milestones, (list, { id, done }: { id: string; done: boolean }) =>
    list.map((m) => (m.id === id ? { ...m, done } : m))
  );
  const [, start] = useTransition();
  const doneCount = items.filter((m) => m.done).length;

  return (
    <div>
      <div className="mb-2 h-2 overflow-hidden rounded-full bg-tile-2" role="progressbar" aria-valuenow={doneCount} aria-valuemax={items.length} aria-label="Milestones done">
        <div className="h-full rounded-full bg-good transition-all" style={{ width: `${items.length ? (doneCount / items.length) * 100 : 0}%` }} />
      </div>
      <ul className="divide-y divide-line">
        {items.map((m) => (
          <li key={m.id}>
            <label className="flex cursor-pointer items-center gap-3 py-2.5 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-[var(--good)]"
                checked={m.done}
                disabled={locked}
                onChange={(e) => {
                  const done = e.target.checked;
                  start(async () => {
                    setOptimistic({ id: m.id, done });
                    await toggleMilestoneAction(requestId, m.id, done);
                  });
                }}
              />
              <span className={m.done ? "text-muted line-through" : ""}>{m.label}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Stars({ name, label }: { name: string; label: string }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-[13px] font-semibold">{label}</legend>
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className="cursor-pointer">
            <input type="radio" name={name} value={n} required className="peer sr-only" />
            <span className="grid size-9 place-items-center rounded-lg border border-line text-sm peer-checked:border-char peer-checked:bg-char peer-checked:text-bg peer-focus-visible:outline-2 peer-focus-visible:outline-focus">
              {n}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function CompleteForm({ requestId }: { requestId: string }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(completeAction, {});
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="requestId" value={requestId} />
      <div className="flex flex-wrap gap-6">
        <Stars name="quality" label="Quality of the work" />
        <Stars name="satisfaction" label="Overall satisfaction" />
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-semibold">Delivered on time?</legend>
          <div className="flex gap-3 pt-2 text-sm">
            <label className="flex items-center gap-1.5"><input type="radio" name="onTime" value="yes" required /> Yes</label>
            <label className="flex items-center gap-1.5"><input type="radio" name="onTime" value="no" /> No</label>
          </div>
        </fieldset>
      </div>
      <Field label="Anything else?" htmlFor="comment">
        <Textarea id="comment" name="comment" rows={2} placeholder="Optional. Shared with the SMB team, not the supplier." />
      </Field>
      {state.error && <Notice tone="bad">{state.error}</Notice>}
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Mark complete"}</Button>
    </form>
  );
}
