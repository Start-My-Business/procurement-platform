import Link from "next/link";
import { Badge, ButtonLink, Card, LinkTabs, Notice } from "@/components/ui";
import type { AuditRecord } from "@/lib/audit/repo";
import { auditFindingsFor, goalLabel, growthUpside, type Answers, type Report } from "@/lib/concierge/domain";
import { formatDate, gbp } from "@/lib/procurement/domain";

export function ConciergeTabs({ current, tasks, reports }: { current: "chat" | "plan" | "reports"; tasks: number; reports: number }) {
  return (
    <LinkTabs
      label="Concierge"
      current={current}
      tabs={[
        { id: "chat", label: "Concierge", href: "/concierge" },
        { id: "plan", label: `Your plan (${tasks})`, href: "/concierge/plan" },
        { id: "reports", label: `Reports (${reports})`, href: "/concierge/reports" },
      ]}
    />
  );
}

/**
 * Hand-off into the existing-business route: the health audit's consent notice, then the company
 * search with name and website filled in. Straight to the notice, not via /health-audit/start: the
 * browser would remember start's redirect to the notice and send them back there after agreeing.
 */
export const auditHref = (a: Answers) => `/health-audit/consent?${new URLSearchParams({ q: a.name ?? "", ...(a.site ? { w: a.site } : {}) })}`;
/** Hand-off into the startup route: the toolkit, with the idea filled in. */
export const toolkitHref = (a: Answers) => `/toolkit${a.name ? `?${new URLSearchParams({ idea: a.name })}` : ""}`;

const sevTone = { high: "bad", medium: "warn", low: "neutral" } as const;

/** One free report: what we found, quick fixes, and where to go next. */
export function ReportCard({ report, answers, audit, id }: { report: Report; answers: Answers; audit: AuditRecord | null; id?: string }) {
  const fromAudit = answers.stage === "est" && audit ? auditFindingsFor(report.goal, audit.findings) : [];
  const upside = report.goal === "grow" && audit ? growthUpside(answers, audit.findings) : null;
  return (
    <Card id={id} className="scroll-mt-6 overflow-hidden">
      <div className="border-b border-line bg-tile px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[15px] font-semibold">Your free report: {goalLabel(report.goal, report.goalText)}</h3>
          <Badge tone={report.by === "claude" ? "brand" : "neutral"}>{report.by === "claude" ? "Written by Claude" : "Standard first look"}</Badge>
        </div>
        <p className="mt-1 text-[13px] text-muted">{formatDate(report.createdAt.slice(0, 10))}{report.note ? ` · ${report.note}` : ""}</p>
      </div>
      <div className="space-y-5 px-5 py-4 text-sm">
        <div>
          <p>{report.intro}</p>
          <p className="mt-2 text-[15px] font-semibold">{report.headline}</p>
        </div>

        <section aria-label="What I found">
          <h4 className="font-semibold">What I found</h4>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            {report.findings.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </section>

        {report.nameCheck && (
          <section aria-label="Is the name free?">
            <h4 className="flex flex-wrap items-center gap-2 font-semibold">
              Is “{report.nameCheck.query}” free at Companies House?
              {report.nameCheck.sample && <Badge tone="warn">Sample data</Badge>}
            </h4>
            {report.nameCheck.sample ? (
              <p className="mt-1.5 text-muted">Companies House isn’t connected here, so we can’t check the name yet. Once it is, you’ll see companies with similar names.</p>
            ) : report.nameCheck.matches.length ? (
              <ul className="mt-1.5 space-y-1">
                {report.nameCheck.matches.map((m) => (
                  <li key={m.number}>
                    {m.name} <span className="text-muted">· {m.number}{m.status ? ` · ${m.status}` : ""}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1.5">No company with that name. Good news, but check trademarks too.</p>
            )}
            <p className="mt-1.5 text-[13px] text-muted">Domain and trademark checks: coming soon.</p>
          </section>
        )}

        {answers.stage === "est" &&
          (audit ? (
            fromAudit.length > 0 && (
              <section aria-label="From your health audit">
                <h4 className="font-semibold">From your health audit of {audit.company.name}</h4>
                <ul className="mt-1.5 space-y-1.5">
                  {fromAudit.map((f) => (
                    <li key={f.id} className="flex flex-wrap items-baseline gap-2">
                      <Badge tone={sevTone[f.severity]}>{f.severity}</Badge>
                      {f.sample && <Badge tone="warn">Sample data</Badge>}
                      <span>{f.title}</span>
                    </li>
                  ))}
                </ul>
                <Link href={`/health-audit/results/${audit.id}`} className="mt-1.5 inline-block text-[13px] font-semibold underline underline-offset-2">
                  See the full audit
                </Link>
              </section>
            )
          ) : (
            <Notice tone="neutral">
              Want facts, not just a first look? <Link href={auditHref(answers)} className="font-semibold underline underline-offset-2">Run the free health audit</Link> on {answers.name ?? "your business"}: we check Companies House{answers.site ? ` and ${answers.site}` : ""}. What it finds shows up here.
            </Notice>
          ))}

        {report.goal === "grow" &&
          (upside ? (
            <section aria-label="What it could be worth" className="rounded-xl border border-line p-4">
              <h4 className="font-semibold">What fixing this could be worth</h4>
              <p className="mt-1 text-[22px] font-extrabold tracking-tight">
                {gbp(upside.low)} to {gbp(upside.high)} <span className="text-sm font-semibold text-muted">a year</span>
              </p>
              <p className="mt-1 text-[13px] text-muted">An estimate, not a promise. {upside.basis}</p>
            </section>
          ) : (
            <p className="text-[13px] text-muted">
              {audit
                ? "Tell me your typical sale and monthly visitors, and once your audit finds website issues I’ll estimate what fixing them could be worth, with the working shown."
                : "Run the health audit and I’ll estimate what fixing your website could be worth, with the working shown."}
            </p>
          ))}

        {report.competitors.length > 0 && (
          <section aria-label="Who you're up against">
            <h4 className="font-semibold">Who you’re up against</h4>
            <ul className="mt-1.5 space-y-1">
              {report.competitors.map((c) => (
                <li key={c.type}>
                  <b>{c.type}</b>: {c.note}
                </li>
              ))}
            </ul>
          </section>
        )}

        {report.quickFixes.length > 0 && (
          <section aria-label="Quick fixes">
            <h4 className="font-semibold">Quick fixes</h4>
            <ol className="mt-1.5 list-decimal space-y-1 pl-5">
              {report.quickFixes.map((q) => (
                <li key={q.title}>
                  <b>{q.title}</b>. <span className="text-muted">{q.why}</span>
                </li>
              ))}
            </ol>
          </section>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <ButtonLink href="/concierge/plan" size="sm">
            {report.added ? `See the ${report.added} ${report.added === 1 ? "task" : "tasks"} added to your plan` : "See your plan"}
          </ButtonLink>
          {answers.stage === "new" ? (
            <ButtonLink href={toolkitHref(answers)} variant="secondary" size="sm">
              Build your step-by-step roadmap
            </ButtonLink>
          ) : (
            <ButtonLink href={audit ? `/health-audit/results/${audit.id}` : auditHref(answers)} variant="secondary" size="sm">
              {audit ? "See your full health audit" : "Run the free health audit"}
            </ButtonLink>
          )}
        </div>
      </div>
    </Card>
  );
}
