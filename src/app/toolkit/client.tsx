"use client";
// The small interactive parts of the roadmap: ticking checks, asking for advice, and saving a
// roadmap built before sign-up to the account.
import { useEffect, useRef, useState, useTransition } from "react";
import { Button, Notice } from "@/components/ui";
import type { Advice } from "@/lib/toolkit/ai";
import { adviceAction, claimJourneyAction, toggleCheckAction } from "./actions";

export function Checklist({ stageId, checks, ticked, byJobs }: { stageId: string; checks: string[]; ticked: number[]; byJobs: number[] }) {
  const [on, setOn] = useState(() => new Set(ticked));
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  // Keep in step with the server after a refresh (e.g. a job signed off elsewhere).
  const key = ticked.join(",");
  const last = useRef(key);
  useEffect(() => {
    if (last.current !== key) {
      last.current = key;
      setOn(new Set(ticked));
    }
  }, [key, ticked]);

  const toggle = (i: number, value: boolean) => {
    setError(null);
    setOn((prev) => {
      const next = new Set(prev);
      if (value) next.add(i);
      else next.delete(i);
      return next;
    });
    start(async () => {
      const r = await toggleCheckAction(stageId, i, value);
      if (r.error) {
        setError(r.error);
        setOn((prev) => {
          const back = new Set(prev);
          if (value) back.delete(i);
          else back.add(i);
          return back;
        });
      }
    });
  };

  return (
    <div className="space-y-2">
      <ul className="space-y-2">
        {checks.map((c, i) => {
          const job = byJobs.includes(i);
          return (
            <li key={c}>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-bg px-4 py-2.5 text-sm has-[:checked]:border-char has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus">
                <input
                  type="checkbox"
                  checked={job || on.has(i)}
                  disabled={job}
                  onChange={(e) => toggle(i, e.target.checked)}
                  className="mt-0.5 size-4 shrink-0 accent-[var(--char)]"
                />
                <span className="flex-1">{c}</span>
                {job && <span className="text-[12px] font-semibold text-good">Done through SMB</span>}
              </label>
            </li>
          );
        })}
      </ul>
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  );
}

export function AdviceBox({ stageId, stageLabel }: { stageId: string; stageLabel: string }) {
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ask = () =>
    start(async () => {
      setError(null);
      const r = await adviceAction(stageId);
      if ("error" in r) setError(r.error);
      else setAdvice(r);
    });

  return (
    <div className="space-y-3" aria-live="polite">
      {!advice && (
        <Button variant="secondary" onClick={ask} disabled={pending}>
          {pending ? "Thinking…" : "Get AI advice for this stage"}
        </Button>
      )}
      {error && <Notice tone="bad">{error}</Notice>}
      {advice && (
        <div className="rounded-xl border border-line p-4">
          <h3 className="mb-2 text-sm font-semibold">{advice.by === "claude" ? `Advice for ${stageLabel}` : `Still to do on ${stageLabel}`}</h3>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm">
            {advice.steps.map((s, i) => (
              <li key={i}>
                {s.action && <b>{s.action}: </b>}
                {s.detail}
              </li>
            ))}
          </ol>
          {advice.note && <p className="mt-3 text-[12.5px] text-muted">{advice.note}</p>}
          {advice.by === "claude" && <p className="mt-3 text-[12.5px] text-muted">Written by Claude from your answers. Check anything about tax or law with an accountant or solicitor.</p>}
        </div>
      )}
    </div>
  );
}

/** Signed in with a roadmap still in this browser: save it to the account. */
export function AutoClaim() {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    void claimJourneyAction();
  }, []);
  return <p className="text-sm text-muted">Saving your roadmap to your account…</p>;
}
