"use client";
// The question the concierge is waiting on: tap an answer, or type one. Works without JavaScript
// (each answer is a form post); with it, the buttons show the concierge is thinking.
import { useEffect, useRef } from "react";
import { ActionForm, PendingSteps, SubmitButton } from "@/components/action-form";
import { ButtonLink, Input } from "@/components/ui";
import type { Question } from "@/lib/concierge/domain";
import { answerAction } from "./actions";

export function QuestionForm({ question, answered }: { question: Question; answered: number }) {
  const textOnly = !question.options?.length;
  const ref = useRef<HTMLDivElement>(null);
  // Once the conversation has started, bring each new question into view and put the focus on it.
  useEffect(() => {
    if (!answered || !ref.current) return;
    ref.current.scrollIntoView({ block: "nearest" });
    ref.current.querySelector<HTMLElement>('input[name="text"], button[name="v"]')?.focus({ preventScroll: true });
  }, [answered]);
  const label = textOnly ? "Your answer" : "Or tell me in your own words";
  return (
    <div ref={ref}>
    <ActionForm action={answerAction} className="space-y-3">
      <input type="hidden" name="q" value={question.id} />
      {/* Pressing Enter in the text box sends the typed answer, not the first option. */}
      <button type="submit" className="sr-only" tabIndex={-1} aria-hidden="true">
        Send
      </button>
      {(question.options?.length || question.skip || question.afterReport) && (
        <div role="group" aria-label="Pick an answer" className="flex flex-wrap gap-2">
          {question.options?.map((o) => (
            <SubmitButton key={o.value} name="v" value={o.value} variant="secondary" size="sm" className="h-auto py-2 text-left whitespace-normal">
              <span>
                {o.label}
                {o.hint && <span className="font-normal text-muted"> · {o.hint}</span>}
              </span>
            </SubmitButton>
          ))}
          {question.skip && (
            <SubmitButton name="v" value="none" variant="secondary" size="sm">
              {question.skip}
            </SubmitButton>
          )}
          {question.afterReport && (
            <ButtonLink href="/concierge/plan" size="sm">
              Show my plan
            </ButtonLink>
          )}
        </div>
      )}
      {question.placeholder !== undefined && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1 text-[13px] font-semibold text-muted">
            {label}
            <Input name="text" maxLength={question.id === "name" ? 160 : 500} placeholder={question.placeholder} required={textOnly && !question.skip} autoComplete="off" className="mt-1" />
          </label>
          <SubmitButton pendingLabel="Thinking…">Send</SubmitButton>
        </div>
      )}
      <PendingSteps title="Thinking…" steps={["Reading your answer", "Checking what we know", "Putting it together"]} />
    </ActionForm>
    </div>
  );
}
