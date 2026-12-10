import type { Metadata } from "next";
import { Suspense } from "react";
import { Badge, ButtonLink, Card, Notice, PageHeader, ScoreRing, Skeleton } from "@/components/ui";
import { healthStatus } from "@/lib/audit/domain";
import { getAuditRepo } from "@/lib/audit/repo";
import { SOURCE_COUNT } from "@/lib/audit/sources";
import { auditViewer } from "@/lib/audit/visitor";
import { orderDetailsHref } from "@/lib/platform/domain";
import { formatDate } from "@/lib/procurement/domain";

export const metadata: Metadata = { title: "Business health audit" };

async function Landing() {
  const { session, owner } = await auditViewer();
  if (session && !owner) {
    return <Notice>The health audit is for customer businesses. Switch to your business account to run one.</Notice>;
  }
  const repo = owner ? await getAuditRepo(owner) : null;
  const [latest, consent] = repo ? await Promise.all([repo.latest(), repo.consent()]) : [null, null];
  const start = consent?.granted ? "/health-audit/start" : "/health-audit/consent";
  const procurement = session ? "/procurement/new" : orderDetailsHref("/procurement/new");

  return (
    <div className="space-y-6">
      {latest && (
        <Card className="flex flex-wrap items-center gap-4 p-5">
          {latest.scores.overall != null && <ScoreRing score={latest.scores.overall} good={75} warn={50} label="Business health score" />}
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">Your latest audit: {latest.company.name}</h2>
            <p className="text-sm text-muted">
              Run {formatDate(latest.createdAt.slice(0, 10))} · {healthStatus(latest.scores.overall).label}
              {latest.expiresAt && " · saved on this browser"}
            </p>
          </div>
          <ButtonLink href={`/health-audit/results/${latest.id}`}>See your results</ButtonLink>
        </Card>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="flex flex-col gap-3 p-6">
          <h2 className="text-lg font-semibold">Free business health audit</h2>
          <p className="text-sm text-muted">
            We check your Companies House record, your website and your email security set-up, and tell you which of the {SOURCE_COUNT} sources we can’t check yet.
            You get a score, the quick wins, and a 90-day plan. Ready in about a minute. No login required.
          </p>
          <div className="mt-auto">
            <ButtonLink href={start} variant="brand">
              {latest ? "Run a new audit" : "Start the free audit"}
            </ButtonLink>
          </div>
        </Card>
        <Card className="flex flex-col gap-3 p-6">
          <h2 className="text-lg font-semibold">I know what I need</h2>
          <p className="text-sm text-muted">
            Go straight to procurement: describe what you need, get fixed-price quotes from approved suppliers, and compare on time, cost, quality and satisfaction.
          </p>
          <div className="mt-auto">
            <ButtonLink href={procurement} variant="secondary">
              Go to Procurement
            </ButtonLink>
          </div>
        </Card>
      </div>
      {!session && (
        <p className="text-[13px] text-muted">
          <Badge>No account needed</Badge> Free, including the SEO fixes. Your audit is saved on this browser and kept for 12 months after your last visit.
        </p>
      )}
    </div>
  );
}

export default function HealthAuditPage() {
  return (
    <>
      <PageHeader title="Business health audit" sub="A free check of your business, with a plan to fix what we find." />
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Landing />
      </Suspense>
    </>
  );
}
