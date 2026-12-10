import type { Metadata } from "next";
import { Suspense } from "react";
import { Button, ButtonLink, Card, Notice, PageHeader, Skeleton, cx } from "@/components/ui";
import { replay } from "@/lib/concierge/domain";
import { emptyPlan } from "@/lib/concierge/repo";
import { conciergeViewer, latestAudit } from "@/lib/concierge/run";
import { startOverAction } from "./actions";
import { ConciergeTabs, ReportCard } from "./_components";
import { QuestionForm } from "./question-form";

export const metadata: Metadata = { title: "AI concierge" };

async function Conversation() {
  const v = await conciergeViewer();
  if (v.notForYou) return <Notice>The concierge is for businesses. Switch to your business account to use it.</Notice>;
  const plan = (await v.repo?.get()) ?? emptyPlan();
  const { messages, question, answers } = replay(plan.turns);
  const audit = answers.stage === "est" ? await latestAudit(v.owner) : null;
  const lastReport = messages.findLastIndex((m) => m.kind === "report");

  return (
    <div className="space-y-5">
      <ConciergeTabs current="chat" tasks={plan.tasks.filter((t) => !t.done).length} reports={Object.keys(plan.reports).length} />
      <Card className="p-5">
        <ol className="space-y-3" aria-label="Conversation" aria-live="polite">
          {messages.map((m, i) => {
            if (m.kind === "report") {
              const report = plan.reports[m.key];
              return (
                <li key={i}>
                  {report ? (
                    <ReportCard report={report} answers={answers} audit={audit} id={i === lastReport ? "latest" : undefined} />
                  ) : (
                    <Notice>This report couldn’t be saved. Start over to try again.</Notice>
                  )}
                </li>
              );
            }
            if (m.kind === "link")
              return (
                <li key={i}>
                  <ButtonLink href={m.href} variant="brand" size="sm">
                    {m.label}
                  </ButtonLink>
                </li>
              );
            const me = m.kind === "me";
            return (
              <li key={i} className={cx("flex", me && "justify-end")}>
                <p className={cx("max-w-[85%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-line", me ? "bg-char text-bg" : "bg-tile")}>
                  <span className="sr-only">{me ? "You: " : "Concierge: "}</span>
                  {m.text}
                </p>
              </li>
            );
          })}
        </ol>
        <div id="now" className="mt-5 scroll-mt-6 border-t border-line pt-4">
          {question ? <QuestionForm key={plan.turns.length} question={question} answered={plan.turns.length} /> : <Notice tone="bad">Something went wrong with this conversation. Start over to try again.</Notice>}
        </div>
      </Card>
      <div className="flex flex-wrap items-center gap-3 text-[13px] text-muted">
        {v.session ? (
          <p className="flex-1">Saved to your business. Everything here is free.</p>
        ) : (
          <p className="flex-1">
            Free, with no account. Your answers are kept for 12 months after your last visit so you can pick up where you left off, then deleted. Start over deletes them now.
          </p>
        )}
        {plan.turns.length > 0 && (
          <details className="group">
            <summary className="cursor-pointer rounded-full px-3 py-1.5 font-semibold hover:bg-tile hover:text-ink">Start over</summary>
            <form action={startOverAction} className="mt-2 flex flex-wrap items-center gap-2">
              <span>This deletes your conversation, reports and plan.</span>
              <Button type="submit" variant="secondary" size="sm">
                Delete and start over
              </Button>
            </form>
          </details>
        )}
      </div>
    </div>
  );
}

export default function ConciergePage() {
  return (
    <>
      <PageHeader title="AI concierge" sub="Tell me where you are and what you’d like to achieve. I’ll give you a free report and a plan, one question at a time." />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Conversation />
      </Suspense>
    </>
  );
}
