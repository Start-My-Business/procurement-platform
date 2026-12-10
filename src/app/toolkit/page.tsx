import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, ButtonLink, Card, Field, Notice, PageHeader, RadioCard, Select, Skeleton, Textarea, cx } from "@/components/ui";
import { gbp, type PackageOffer } from "@/lib/procurement/domain";
import { getRepo } from "@/lib/procurement/repo";
import { orderDetailsHref } from "@/lib/platform/domain";
import type { Session } from "@/lib/session";
import {
  ADVISOR_URL,
  EMPLOYEES,
  PHASES,
  REQUEST_STATUS_LABEL,
  SECTORS,
  START_POINTS,
  STATUS_LABEL,
  STATUS_TONE,
  VAT,
  checksFromJobs,
  currentStage,
  effectiveChecks,
  exitReady,
  journeySummary,
  neighbours,
  stageStatus,
  visibleStages,
  type RoadmapLink,
  type Stage,
} from "@/lib/toolkit/domain";
import type { Journey } from "@/lib/toolkit/repo";
import { peekVisitorJourney, toolkit } from "@/lib/toolkit/visitor";
import { chooseAction, markStageAction, resetJourneyAction, startJourneyAction } from "./actions";
import { AdviceBox, AutoClaim, Checklist } from "./client";

export const metadata: Metadata = { title: "Startup toolkit" };

// ---------- onboarding (ai-toolkit.html: "Tell us about your business") ----------
function Onboarding({ signedIn, idea }: { signedIn: boolean; idea?: string }) {
  return (
    <Card className="mx-auto max-w-2xl p-6">
      <h2 className="text-xl font-semibold">Tell us about your business</h2>
      <p className="mb-5 text-sm text-muted">Five quick questions. We use your answers to build a roadmap from idea to a running business.</p>
      <ActionForm action={startJourneyAction} className="space-y-5">
        <Field label="What is your business idea?" htmlFor="idea">
          <Textarea id="idea" name="idea" rows={3} maxLength={500} required placeholder="e.g. A subscription box of locally roasted coffee for offices" defaultValue={idea} />
        </Field>
        <Field label="What sector?" htmlFor="sector">
          <Select id="sector" name="sector" required defaultValue="">
            <option value="" disabled>Choose a sector</option>
            {SECTORS.map((s) => <option key={s}>{s}</option>)}
          </Select>
        </Field>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-semibold">Where are you now?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {START_POINTS.map((p, i) => <RadioCard key={p.id} name="start" value={p.id} title={p.label} defaultChecked={i === 0} />)}
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-semibold">Do you have employees (or plan to hire soon)?</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {EMPLOYEES.map((p, i) => <RadioCard key={p.id} name="employees" value={p.id} title={p.label} defaultChecked={i === 0} />)}
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-semibold">Are you VAT registered (or expect to exceed £90k turnover)?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {VAT.map((p, i) => <RadioCard key={p.id} name="vat" value={p.id} title={p.label} defaultChecked={i === 0} />)}
          </div>
        </fieldset>
        <SubmitButton pendingLabel="Building your roadmap…">Build my roadmap →</SubmitButton>
        {!signedIn && <p className="text-[13px] text-muted"><Badge>No account needed</Badge> Free. Your roadmap is saved on this browser and kept for 12 months after your last visit.</p>}
      </ActionForm>
    </Card>
  );
}

// ---------- the journey ----------
function Timeline({ journey, links, current }: { journey: Journey; links: RoadmapLink[]; current: string }) {
  const stages = visibleStages(journey.choices);
  return (
    <nav aria-label="Your roadmap" className="space-y-4">
      {PHASES.map((phase, pi) => {
        const inPhase = stages.filter((s) => s.phase === pi);
        if (!inPhase.length) return null;
        return (
          <div key={phase}>
            <h3 className="mb-1.5 text-[12px] font-semibold tracking-wide text-muted uppercase">{phase}</h3>
            <ol className="space-y-1">
              {inPhase.map((s) => {
                const st = stageStatus(s, journey.progress, links, journey.choices);
                return (
                  <li key={s.id}>
                    <Link
                      href={`/toolkit?stage=${s.id}`}
                      aria-current={s.id === current ? "step" : undefined}
                      className={cx(
                        "flex min-h-10 items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-sm",
                        s.id === current ? "bg-char font-semibold text-bg" : "hover:bg-tile",
                      )}
                    >
                      <span>{s.label}</span>
                      <span className={cx("text-[11px] font-semibold", s.id === current ? "" : st === "done" ? "text-good" : st === "in_progress" ? "text-warn" : "text-muted")}>
                        {st === "done" ? "✓" : st === "in_progress" ? "●" : ""}
                        <span className="sr-only">{STATUS_LABEL[st]}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </div>
        );
      })}
    </nav>
  );
}

function DecisionBlock({ stage, journey }: { stage: Stage; journey: Journey }) {
  const d = stage.decision!;
  const chosen = d.opts.find((o) => o.id === journey.choices[d.field]);
  if (chosen) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-tile px-4 py-3 text-sm">
        <span>You chose: <b>{chosen.label}</b></span>
        <span aria-hidden>·</span>
        <ActionForm action={chooseAction} className="inline">
          <input type="hidden" name="field" value={d.field} />
          <input type="hidden" name="value" value="" />
          <button type="submit" className="underline">Change</button>
        </ActionForm>
      </div>
    );
  }
  return (
    <section aria-labelledby="decision" className="space-y-3">
      <h3 id="decision" className="flex items-center gap-2 font-semibold">
        <Badge tone="warn">Decision required</Badge> {d.prompt}
      </h3>
      <ActionForm action={chooseAction} className="space-y-3">
        <input type="hidden" name="field" value={d.field} />
        <div className="grid gap-3 md:grid-cols-2">
          {d.opts.map((o) => (
            <RadioCard key={o.id} name="value" value={o.id} title={o.label} required>
              <span className="block">{o.sum}</span>
              <span className="mt-1.5 block"><b className="text-good">Good for:</b> {o.good.join(", ")}</span>
              <span className="block"><b className="text-warn">Watch out:</b> {o.watch.join(", ")}</span>
            </RadioCard>
          ))}
        </div>
        <SubmitButton pendingLabel="Saving…">Confirm my choice</SubmitButton>
      </ActionForm>
    </section>
  );
}

async function Services({ stage, session, links }: { stage: Stage; session: Session | null; links: RoadmapLink[] }) {
  if (!stage.services.length) return null;
  const repo = session ? await getRepo(session) : null;
  const packages = new Map<string, PackageOffer[]>();
  if (repo) for (const c of new Set(stage.services.map((s) => s.category))) packages.set(c, await repo.listPackages(c));
  const details = orderDetailsHref(`/toolkit?stage=${stage.id}`);

  return (
    <section aria-labelledby="services" className="space-y-3">
      <h3 id="services" className="font-semibold">Services for this stage</h3>
      {!session && (
        <Notice tone="brand">
          SMB can do these for you through vetted suppliers, at a fixed price. <Link href={details} className="font-semibold underline">Let SMB handle this</Link>: tell us where
          to send updates and we’ll show you the options. Your roadmap comes with you.
        </Notice>
      )}
      <ul className="space-y-3">
        {stage.services.map((svc) => {
          const ref = `${stage.id}.${svc.key}`;
          const mine = links.filter((l) => l.stageId === stage.id && l.serviceKey === svc.key);
          const offers = svc.quoteOnly ? [] : (packages.get(svc.category) ?? []).slice(0, 3);
          return (
            <li key={svc.key} className="rounded-xl border border-line p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="font-semibold">{svc.name}</h4>
                  <p className="text-[13px] text-muted">{svc.desc}</p>
                  {svc.note && <p className="mt-1 text-[12.5px] text-warn">{svc.note}</p>}
                </div>
                {svc.quoteOnly && <Badge>Custom quote</Badge>}
              </div>
              {mine.length > 0 && (
                <ul className="mt-3 space-y-1 text-sm">
                  {mine.map((l) => (
                    <li key={l.requestId} className="flex flex-wrap items-center gap-2">
                      <Badge tone={l.status === "completed" ? "good" : l.status === "cancelled" ? "neutral" : "warn"}>{REQUEST_STATUS_LABEL[l.status]}</Badge>
                      <Link href={`/procurement/requests/${l.requestId}`} className="underline">{l.title}</Link>
                    </li>
                  ))}
                </ul>
              )}
              {session && offers.length > 0 && (
                <ul className="mt-3 space-y-2">
                  {offers.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-tile px-3 py-2 text-sm">
                      <span className="min-w-0">
                        <b>{p.name}</b> · {gbp(p.price)} {p.sample && <Badge tone="warn">Sample price</Badge>}
                        <span className="block text-[12.5px] text-muted">By {p.supplierName} · ready in about {p.turnaroundDays} day{p.turnaroundDays === 1 ? "" : "s"}</span>
                      </span>
                      <ButtonLink href={`/procurement/new/order/${p.id}?roadmap=${encodeURIComponent(ref)}`} size="sm">Order</ButtonLink>
                    </li>
                  ))}
                </ul>
              )}
              {session && (
                <div className="mt-3">
                  <ButtonLink href={`/procurement/new?roadmap=${encodeURIComponent(ref)}`} variant="secondary" size="sm">Get a quote</ButtonLink>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Header({ journey, links, signedIn }: { journey: Journey; links: RoadmapLink[]; signedIn: boolean }) {
  const sum = journeySummary(journey.choices, journey.progress, links);
  const ready = exitReady(journey.choices, journey.progress, links);
  return (
    <Card className="flex flex-wrap items-center gap-4 p-5">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] text-muted">{journey.profile.sector}</div>
        <h2 className="truncate font-semibold">{journey.profile.idea}</h2>
        <p className="text-sm text-muted">
          {sum.done} of {sum.total} stages done{sum.inProgress ? ` · ${sum.inProgress} in progress` : ""}
          {!signedIn && " · saved on this browser"}
        </p>
      </div>
      {ready ? <Badge tone="good">Exit-ready</Badge> : <Badge tone={sum.done || sum.inProgress ? "warn" : "neutral"}>{sum.done || sum.inProgress ? "In progress" : "Not started"}</Badge>}
      <ButtonLink href={ADVISOR_URL} variant="secondary" size="sm">Talk to an SMB Advisor</ButtonLink>
    </Card>
  );
}

async function JourneyView({ journey, links, session, wanted }: { journey: Journey; links: RoadmapLink[]; session: Session | null; wanted: string | null }) {
  const stage = currentStage(journey.choices, wanted, journey.currentStage);
  const { prev, next, index, total } = neighbours(journey.choices, stage.id);
  const status = stageStatus(stage, journey.progress, links, journey.choices);
  const ticked = effectiveChecks(stage, journey.progress, links);
  const byJobs = checksFromJobs(stage, journey.progress, links);
  const done = journey.progress[stage.id]?.done ?? false;

  return (
    <div className="space-y-6">
      <Header journey={journey} links={links} signedIn={Boolean(session)} />
      <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
        <aside className="space-y-4">
          <Timeline journey={journey} links={links} current={stage.id} />
          <form action={resetJourneyAction}>
            <button type="submit" className="text-[13px] text-muted underline">Reset journey</button>
          </form>
        </aside>
        <Card className="space-y-6 p-6" id="stage">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
              <span>Stage {index + 1} of {total}</span>
              <span aria-hidden>·</span>
              <span>{PHASES[stage.phase]}</span>
              <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>
              {stage.impact.map((t) => <Badge key={t} tone="brand">{t}</Badge>)}
            </div>
            <h2 className="mt-1 text-2xl font-bold">{stage.label}</h2>
            <p className="text-muted">{stage.tagline}</p>
            <p className="mt-3 text-sm">{stage.desc}</p>
            {stage.note && <Notice>{stage.note}</Notice>}
          </div>

          {stage.decision && <DecisionBlock stage={stage} journey={journey} />}

          <section aria-labelledby="checklist" className="space-y-3">
            <h3 id="checklist" className="font-semibold">Checklist for this stage</h3>
            <Checklist stageId={stage.id} checks={stage.checks} ticked={ticked} byJobs={byJobs} />
          </section>

          <Suspense fallback={<Skeleton className="h-32" />}>
            <Services stage={stage} session={session} links={links} />
          </Suspense>

          <section aria-labelledby="advice" className="space-y-3">
            <h3 id="advice" className="font-semibold">Advice</h3>
            <AdviceBox key={stage.id} stageId={stage.id} stageLabel={stage.label} />
            <p className="text-[13px] text-muted">
              Want to talk it through? <a href={ADVISOR_URL} className="underline">Ask an advisor</a>.
            </p>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
            {prev ? <ButtonLink href={`/toolkit?stage=${prev.id}`} variant="secondary">← Previous</ButtonLink> : <span />}
            <div className="flex flex-wrap items-center gap-2">
              <ActionForm action={markStageAction}>
                <input type="hidden" name="stageId" value={stage.id} />
                <input type="hidden" name="done" value={done ? "no" : "yes"} />
                <SubmitButton variant={done ? "secondary" : "primary"} pendingLabel="Saving…">{done ? "✓ Marked complete" : "Mark stage complete"}</SubmitButton>
              </ActionForm>
              {next && <ButtonLink href={`/toolkit?stage=${next.id}`} variant="secondary">Next stage →</ButtonLink>}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

async function Toolkit({ searchParams }: { searchParams: PageProps<"/toolkit">["searchParams"] }) {
  const tk = await toolkit();
  if (tk.notForYou) return <Notice>The startup toolkit is for businesses. Switch to your business account to use it.</Notice>;
  const sp = await searchParams;
  const wanted = sp.stage;
  if (!tk.journey) {
    if (tk.session && (await peekVisitorJourney())) return <AutoClaim />;
    // From the concierge: start with their idea filled in.
    return <Onboarding signedIn={Boolean(tk.session)} idea={typeof sp.idea === "string" ? sp.idea.slice(0, 500) : undefined} />;
  }
  return <JourneyView journey={tk.journey} links={tk.links} session={tk.session} wanted={typeof wanted === "string" ? wanted : null} />;
}

export default function ToolkitPage(props: PageProps<"/toolkit">) {
  return (
    <>
      <PageHeader
        title="Startup toolkit"
        sub="Your roadmap from idea to a running business: what to do at each stage, and the services to get it done."
        action={<ButtonLink href="/toolkit/obligations" variant="secondary" size="sm">Recurring obligations</ButtonLink>}
      />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Toolkit searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

