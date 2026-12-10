import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ButtonLink, Card, CardHeader, PageHeader, ScoreBar, ScoreRing, Skeleton } from "@/components/ui";
import { healthStatus } from "@/lib/audit/domain";
import { dashboardQuickWins, findFigure, nextTask, sectionFigures, SECTIONS } from "@/lib/dashboard/domain";
import { loadDashboard } from "@/lib/dashboard/load";
import { requireCustomer } from "@/lib/session";
import { ActionList, AsOf, Tile } from "./_components";

export const metadata: Metadata = { title: "Dashboard" };

async function Overview() {
  const session = await requireCustomer();
  const { inputs, snapshot } = await loadDashboard(session);
  const figures = snapshot.figures;
  const health = findFigure(figures, "overview", "health");
  const pillars = sectionFigures(figures, "overview").filter((f) => f.kind === "bar");
  const next = nextTask(inputs);
  const wins = dashboardQuickWins(inputs.audit);

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader title="Business health score" action={inputs.audit && <Link href={`/health-audit/results/${inputs.audit.id}`} className="text-sm text-muted underline underline-offset-2">See your audit</Link>} />
          {health?.value != null ? (
            <div className="flex flex-wrap items-start gap-5 p-5">
              <div className="text-center">
                <ScoreRing score={health.value} size="lg" good={75} warn={50} label="Business health score" />
                <div className="mt-1 text-[13px] font-semibold">{healthStatus(health.value).label}</div>
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                {pillars.map((p) => <ScoreBar key={p.key} label={p.label} score={p.value} />)}
                <p className="text-[12.5px] text-muted">{health.note}</p>
              </div>
            </div>
          ) : (
            <div className="space-y-3 p-5">
              <p className="text-sm">Run the free health audit to see how your business is doing on governance, compliance, your website and more. It takes a few minutes.</p>
              <ButtonLink href="/health-audit" variant="brand">Run the free audit</ButtonLink>
            </div>
          )}
        </Card>
        <Card>
          <CardHeader title="Next on your critical path" />
          {next ? (
            <div className="space-y-3 p-5">
              <div>
                <div className="text-lg font-bold">{next.title}</div>
                <p className="text-sm text-muted">{next.impact}</p>
              </div>
              <ButtonLink href={next.href} variant={next.cta === "Let SMB handle this" ? "brand" : "primary"}>{next.cta}</ButtonLink>
            </div>
          ) : (
            <div className="space-y-3 p-5">
              <p className="text-sm text-muted">Nothing needs you right now.</p>
              <ButtonLink href="/procurement/new" variant="secondary">Get quotes for a service</ButtonLink>
            </div>
          )}
        </Card>
      </div>

      <section aria-labelledby="glance">
        <h2 id="glance" className="text-lg font-bold">Your business at a glance</h2>
        <p className="mb-3 text-sm text-muted">Select a section to see the detail behind the number.</p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {SECTIONS.map((s) => {
            const tile = findFigure(figures, s, "tile");
            return tile ? <Tile key={s} section={s} tile={tile} flag={findFigure(figures, s, "flag")} /> : null;
          })}
        </div>
      </section>

      <Card>
        <CardHeader title="Quick wins" sub="Ranked by risk and urgency from your health audit." />
        <ActionList actions={wins} empty={inputs.audit ? "No open findings. Well done." : "Run the free health audit to find quick wins."} />
      </Card>

      <AsOf iso={snapshot.asOf} />
    </div>
  );
}

export default function DashboardPage() {
  return (
    <>
      <PageHeader title="Dashboard" sub="How your business is doing, and what to do next." action={<ButtonLink href="/procurement/new">New request</ButtonLink>} />
      <Suspense fallback={<div className="space-y-6"><Skeleton className="h-48" /><Skeleton className="h-64" /></div>}>
        <Overview />
      </Suspense>
    </>
  );
}
