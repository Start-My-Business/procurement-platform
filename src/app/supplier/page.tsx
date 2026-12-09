import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { KpiCards } from "@/components/procurement";
import { Badge, ButtonLink, Card, CardHeader, Notice, PageHeader, Skeleton, Stat } from "@/components/ui";
import { checklist, codeAccepted, lineProblem, panelState, type ComplianceProfile } from "@/lib/compliance/domain";
import { categoryLabel, daysBetween, formatDate, gbp, pendingChanges, today } from "@/lib/procurement/domain";
import { activeJobs, completedJobs, quotesNeeded, supplierAlerts } from "@/lib/procurement/supplier";
import { loadCompliance, loadSupplier } from "./_data";

/** The four steps from sign-up to the matching pool (shown until SMB approves). */
function Onboarding({ p, now }: { p: ComplianceProfile; now: string }) {
  const docsDone = p.categories.length > 0 && checklist(p, now).filter((l) => l.rule.required).every((l) => l.state === "verified" || l.state === "pending" || l.state === "expiring");
  const steps = [
    { done: p.categories.length > 0, title: "Choose your services", detail: "What you offer decides which documents you need.", href: "/supplier/compliance" },
    { done: docsDone, title: "Upload your documents", detail: "Insurance, registrations and your GDPR policy.", href: "/supplier/compliance" },
    { done: codeAccepted(p.code), title: "Accept the Supplier Code of Conduct", detail: "Read it and sign the acceptance at the end.", href: "/supplier/code" },
    { done: p.approved, title: "SMB review", detail: "We verify each document, assign your tier and add you to the panel. Usually within two working days.", href: null },
  ];
  const next = steps.findIndex((x) => !x.done);
  return (
    <Card>
      <CardHeader title="Join the SMB supplier panel" sub="Four steps to start receiving requests for quotes." />
      <ol className="divide-y divide-line">
        {steps.map((x, i) => (
          <li key={x.title} className="flex items-start gap-3 px-5 py-3">
            <span aria-hidden className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold ${x.done ? "bg-good text-bg" : i === next ? "bg-char text-bg" : "bg-tile-2 text-muted"}`}>
              {x.done ? "✓" : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-semibold">
                {x.title}
                <span className="sr-only">{x.done ? " (done)" : i === next ? " (next step)" : ""}</span>
              </div>
              <div className="text-[13px] text-muted">{x.detail}</div>
            </div>
            {x.href && i === next && <ButtonLink href={x.href} size="sm">Continue</ButtonLink>}
          </li>
        ))}
      </ol>
    </Card>
  );
}

export const metadata: Metadata = { title: "Supplier portal" };

async function Overview() {
  const [{ me, work, currentTerms }, { profile }] = await Promise.all([loadSupplier(), loadCompliance()]);
  if (!me) {
    return <Notice tone="bad">We couldn’t find your supplier details. Contact Start My Business and we’ll sort it out.</Notice>;
  }
  const active = activeJobs(work);
  const done = completedJobs(work);
  const need = quotesNeeded(work);
  const now = today();
  const overdue = active.filter((w) => now > w.job!.finishDate).length;
  const changes = active.filter((w) => pendingChanges(w.job!.changes, "customer").length).length;
  const earned = [...active, ...done].reduce((a, w) => a + (w.job?.supplierPrice ?? 0), 0);
  const status = profile ? panelState(profile, now) : { label: me.approved ? "Approved" : "Applicant", tone: "warn" as const, detail: "" };
  // Compliance problems come first: they stop new work.
  const docAlerts = profile
    ? [...new Set(checklist(profile, now).filter((l) => l.rule.required && l.state !== "missing").map(lineProblem).filter((x): x is string => Boolean(x)))].map((text) => ({
        tone: "bad" as const,
        text,
        href: "/supplier/compliance",
      }))
    : [];
  const expiring = profile ? checklist(profile, now).filter((l) => l.state === "expiring" && !l.renewalPending) : [];
  const alerts = [
    ...(profile?.approved ? docAlerts : []),
    ...expiring.map((l) => ({ tone: "warn" as const, text: `${l.requirement.label} expires on ${formatDate(l.valid!.expiresOn!)}. Upload the renewal.`, href: "/supplier/compliance" })),
    ...(profile?.approved && !codeAccepted(profile.code) ? [{ tone: "bad" as const, text: "Accept the current Supplier Code of Conduct to keep receiving requests.", href: "/supplier/code" }] : []),
    ...supplierAlerts(work, me, Boolean(currentTerms), now),
  ];

  return (
    <div className="space-y-6">
      {profile && !profile.approved && <Onboarding p={profile} now={now} />}
      <Card>
        <CardHeader title={me.name} sub="Your entry on the SMB supplier panel" action={<Badge tone={status.tone}>{status.label}</Badge>} />
        <div className="space-y-3 px-5 py-4">
          <p className="text-sm">
            {status.detail}{" "}
            <Link href="/supplier/compliance" className="underline underline-offset-2">Compliance documents</Link>
          </p>
          <div className="flex flex-wrap gap-1.5">
            {me.categories.length ? me.categories.map((c) => <Badge key={c}>{c}</Badge>) : <span className="text-sm text-muted">No services yet</span>}
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Active jobs" value={active.length} tone={active.length ? "good" : undefined} />
        <Stat label="Quotes pending" value={need.length} tone={need.length ? "warn" : undefined} />
        <Stat label="Overdue / changes" value={overdue + changes} tone={overdue + changes ? "bad" : undefined} />
        <Stat label="Jobs completed" value={done.length} />
        <Stat label="Total earned" value={gbp(earned)} note="Your prices, before the SMB fee" />
      </div>

      {alerts.length > 0 && (
        <section aria-label="Needs your attention" className={`space-y-1.5 rounded-2xl border p-4 ${alerts.some((a) => a.tone === "bad") ? "border-bad/40 bg-bad-soft" : "border-warn/40 bg-warn-soft"}`}>
          <h2 className="text-sm font-semibold">
            {alerts.length} item{alerts.length === 1 ? " needs" : "s need"} your attention
          </h2>
          <ul className="space-y-1 text-sm">
            {alerts.map((a) => (
              <li key={a.text}>
                <Link href={a.href} className="underline underline-offset-2">{a.text}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Active jobs" action={<Link href="/supplier/jobs" className="text-sm text-muted underline underline-offset-2">All jobs</Link>} />
          {active.length ? (
            <ul className="divide-y divide-line">
              {active.map((w) => {
                const j = w.job!;
                const accepted = j.milestones.filter((m) => m.status === "accepted").length;
                return (
                  <li key={w.id} className="flex items-center gap-3 px-5 py-3">
                    <div className="min-w-0 flex-1">
                      <Link href={`/supplier/jobs/${w.id}`} className="font-medium hover:underline">{w.title}</Link>
                      <div className="text-[12.5px] text-muted">
                        {j.customerName} · {gbp(j.supplierPrice)} · Due {formatDate(j.finishDate)} · {accepted} of {j.milestones.length} milestones accepted
                      </div>
                    </div>
                    {now > j.finishDate && <Badge tone="bad">Overdue</Badge>}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-5 py-4 text-sm text-muted">No active jobs.</p>
          )}
        </Card>
        <Card>
          <CardHeader title="Quotes needed" action={<Link href="/supplier/quotes" className="text-sm text-muted underline underline-offset-2">All requests</Link>} />
          {need.length ? (
            <ul className="divide-y divide-line">
              {need.map((w) => (
                <li key={w.id} className="flex items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{w.title}</div>
                    <div className="text-[12.5px] text-muted">
                      {categoryLabel(w.category)}
                      {w.quoteDeadline && ` · ${Math.max(0, daysBetween(now, w.quoteDeadline))} days to deadline`}
                    </div>
                  </div>
                  <ButtonLink href={`/supplier/quotes/${w.id}`} size="sm" variant="secondary">Submit quote</ButtonLink>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-4 text-sm text-muted">No quote requests waiting for you.</p>
          )}
        </Card>
      </div>

      {me.approved && (
        <section aria-label="KPI snapshot" className="space-y-3">
          <h2 className="text-[15px] font-semibold">KPI snapshot</h2>
          <KpiCards s={me} />
          <p className="text-[12.5px] text-muted">From the SMB Supplier Code, section 10. Measured over the last 12 months.</p>
        </section>
      )}
    </div>
  );
}

export default function SupplierHome() {
  return (
    <>
      <PageHeader title="Supplier portal" sub="Jobs, quotes and performance in one place." />
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Overview />
      </Suspense>
    </>
  );
}
