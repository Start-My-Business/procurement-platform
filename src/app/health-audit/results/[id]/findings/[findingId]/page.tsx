import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, ButtonLink, Card, CardHeader, Notice, PageHeader, Skeleton } from "@/components/ui";
import { pillarLabel } from "@/lib/audit/domain";
import { getAuditRepo, type BusinessAuditRepo } from "@/lib/audit/repo";
import { auditViewer } from "@/lib/audit/visitor";
import { categoryLabel, gbp } from "@/lib/procurement/domain";
import { getRepo } from "@/lib/procurement/repo";
import { setFindingStatusAction } from "../../../../actions";
import { SEVERITY, SIGN_UP, STATUS, TYPE_LABEL } from "../../../../_components";

export const metadata: Metadata = { title: "Let SMB handle this" };

type P = PageProps<"/health-audit/results/[id]/findings/[findingId]">;

async function FindingView({ params }: { params: P["params"] }) {
  const { id, findingId } = await params;
  const { session, owner } = await auditViewer();
  if (session && !owner) return <Notice>The health audit is for customer businesses.</Notice>;
  if (!owner) redirect("/health-audit");
  const audit = await (await getAuditRepo(owner)).get(id);
  const f = audit?.findings.find((x) => x.id === findingId);
  if (!audit || !f) notFound();
  const biz = owner.kind === "business" ? ((await getAuditRepo(owner)) as BusinessAuditRepo) : null;
  const packages = session && f.category ? await (await getRepo(session)).listPackages(f.category) : [];
  const back = `/health-audit/results/${id}`;
  const q = `finding=${encodeURIComponent(f.id)}`;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      <div className="space-y-5">
        <Card className="space-y-3 p-6">
          <div className="text-[13px] text-muted">{f.category ? categoryLabel(f.category) : pillarLabel(f.pillar)}</div>
          <h2 className="text-xl font-semibold">{f.title}</h2>
          <div className="flex flex-wrap gap-1.5">
            <Badge tone={SEVERITY[f.severity].tone}>{SEVERITY[f.severity].label}</Badge>
            <Badge>{TYPE_LABEL[f.type]}</Badge>
            <Badge>Recommended: {f.timeline}</Badge>
            <Badge tone={STATUS[f.status].tone}>{STATUS[f.status].label}</Badge>
            {f.sample && <Badge tone="warn">From sample data</Badge>}
          </div>
          <p>{f.detail}</p>
          {f.value && (
            <p className="text-sm">
              <b>At stake:</b> {f.value}
            </p>
          )}
          <p className="rounded-xl bg-tile p-3 text-sm">
            <b>Recommended action:</b> {f.action}
          </p>
          {f.requestId && (
            <p className="text-sm">
              {f.status === "done" ? "Fixed through " : "Being dealt with through "}
              <Link href={`/procurement/requests/${f.requestId}`} className="font-semibold underline underline-offset-2">
                your request
              </Link>
              .
            </p>
          )}
        </Card>

        {f.category && f.status !== "done" && (
          <Card>
            <CardHeader title="Let SMB handle this" sub="SMB matches you with a compliance-vetted supplier from our approved panel. Fixed price, no hidden fees. You review and approve the final scope before any work starts." />
            <div className="space-y-3 p-5">
              {!session ? (
                <>
                  <p className="text-sm text-muted">Sign up free to order a fixed-price package or get quotes. Your audit comes with you.</p>
                  <ButtonLink href={SIGN_UP} variant="brand">
                    Sign up to let SMB handle this
                  </ButtonLink>
                </>
              ) : (
                <>
                  {packages.map((p) => (
                    <div key={p.id} className="rounded-xl border border-line p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 className="font-semibold">{p.name}</h3>
                          <p className="text-[13px] text-muted">{p.summary}</p>
                        </div>
                        <div className="text-right">
                          <div className="text-lg font-semibold">{gbp(p.price)}</div>
                          {p.sample && <Badge tone="warn">Sample price</Badge>}
                        </div>
                      </div>
                      <details className="mt-2 text-sm">
                        <summary className="cursor-pointer">What’s included · ready in about {p.turnaroundDays} day{p.turnaroundDays === 1 ? "" : "s"}</summary>
                        <ul className="mt-2 list-disc space-y-0.5 pl-5">{p.deliverables.map((d) => <li key={d}>{d}</li>)}</ul>
                      </details>
                      <div className="mt-3 flex flex-wrap items-center gap-2.5">
                        <ButtonLink href={`/procurement/new/order/${p.id}?${q}`} variant="brand">
                          Order for {gbp(p.price)}, let SMB handle everything
                        </ButtonLink>
                        <span className="text-[13px] text-muted">Delivered by {p.supplierName}</span>
                      </div>
                    </div>
                  ))}
                  <div className="flex flex-wrap items-center gap-3">
                    <ButtonLink href={`/procurement/new?${q}`} variant={packages.length ? "secondary" : "brand"}>
                      {packages.length ? "I want to customise the scope or requirements" : "Get fixed-price quotes"}
                    </ButtonLink>
                  </div>
                </>
              )}
            </div>
          </Card>
        )}
        {!f.category && <Notice tone="neutral">This isn’t something our suppliers cover yet. The recommended action above says what to do.</Notice>}
      </div>

      <aside className="space-y-3">
        {biz && (
          <Card className="space-y-2 p-4">
            <h2 className="text-sm font-semibold">Status</h2>
            <ActionForm action={setFindingStatusAction} className="flex flex-wrap gap-2">
              <input type="hidden" name="findingId" value={f.id} />
              {f.status !== "done" && (
                <SubmitButton name="status" value="done" size="sm" variant="secondary">
                  Mark as done
                </SubmitButton>
              )}
              {f.status !== "dismissed" && f.status !== "done" && (
                <SubmitButton name="status" value="dismissed" size="sm" variant="ghost">
                  Dismiss
                </SubmitButton>
              )}
              {(f.status === "dismissed" || f.status === "done") && (
                <SubmitButton name="status" value="open" size="sm" variant="secondary">
                  Reopen
                </SubmitButton>
              )}
            </ActionForm>
          </Card>
        )}
        <Link href={back} className="block text-sm underline underline-offset-2">
          Back to your results
        </Link>
      </aside>
    </div>
  );
}

export default function FindingPage(props: P) {
  return (
    <>
      <PageHeader title="Business health audit" />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <FindingView params={props.params} />
      </Suspense>
    </>
  );
}
