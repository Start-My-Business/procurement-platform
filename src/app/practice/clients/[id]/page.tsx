import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, CardHeader, Notice, PageHeader, Skeleton } from "@/components/ui";
import { PILLARS } from "@/lib/audit/domain";
import { formatDateTime } from "@/lib/platform/domain";
import { canAsk, canCheck, canSend, clientStage, STAGE } from "@/lib/practice/domain";
import { getPracticeRepo } from "@/lib/practice/repo";
import { formatDate } from "@/lib/procurement/domain";
import { requirePractice } from "@/lib/session";
import { bulkAction, removeClientAction } from "../../actions";
import { SampleBadge, Score, StageBadge } from "../../_components";

export const metadata: Metadata = { title: "Client" };

const SEVERITY = { high: { label: "Serious", tone: "bad" }, medium: { label: "Worth fixing", tone: "warn" }, low: { label: "Minor", tone: "neutral" } } as const;
const pillar = (id: string) => PILLARS.find((p) => p.id === id)?.label ?? id;

async function Client({ params }: { params: PageProps<"/practice/clients/[id]">["params"] }) {
  const session = await requirePractice();
  const { id } = await params;
  const c = await (await getPracticeRepo(session)).getClient(id);
  if (!c) notFound();
  const stage = clientStage(c);
  return (
    <div className="space-y-6">
      <PageHeader title={c.name} sub={<StageBadge client={c} />} />
      <p className="-mt-3 text-sm text-muted">{STAGE[stage].next}</p>
      {c.elsewhere && (
        <Notice tone="neutral">
          Another practice brought this company to SMB first, so they keep it. You can&apos;t ask for consent, run a health check or be credited for it.
        </Notice>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Details" />
          <dl className="grid grid-cols-[10rem_1fr] gap-x-3 gap-y-2 px-5 pb-5 text-sm">
            <dt className="text-muted">Company number</dt>
            <dd>{c.companyNumber ?? "None"}</dd>
            <dt className="text-muted">Companies House</dt>
            <dd>
              {c.chName ? (
                <>
                  {c.chName}
                  {c.chStatus && <span className="text-muted"> ({c.chStatus})</span>} <SampleBadge show={c.chSample} />
                </>
              ) : (
                <span className="text-muted">Not checked</span>
              )}
            </dd>
            <dt className="text-muted">Contact</dt>
            <dd>{[c.contactName, c.contactEmail].filter(Boolean).join(", ") || <span className="text-muted">None</span>}</dd>
            <dt className="text-muted">Website</dt>
            <dd>{c.website ?? <span className="text-muted">None</span>}</dd>
            <dt className="text-muted">Added</dt>
            <dd>{formatDate(c.createdAt)}</dd>
            {c.joinedAt && (
              <>
                <dt className="text-muted">Joined SMB</dt>
                <dd>{formatDate(c.joinedAt)}</dd>
              </>
            )}
          </dl>
        </Card>

        <Card>
          <CardHeader title="Consent" sub="The client answers through their own link." />
          <div className="space-y-3 px-5 pb-5 text-sm">
            {c.consents.length ? (
              <ul className="space-y-1.5">
                {c.consents.map((x, i) => (
                  <li key={i}>
                    <Badge tone={x.granted ? "good" : "bad"}>{x.granted ? "Agreed" : "Said no"}</Badge> <span className="text-muted">{formatDateTime(x.at)}</span>
                    {i === 0 && <span className="text-muted"> (latest)</span>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted">{c.consentAskedAt ? `Asked on ${formatDate(c.consentAskedAt)}. No answer yet.` : "Not asked yet."}</p>
            )}
            {!c.elsewhere && (
              <ActionForm action={bulkAction}>
                <input type="hidden" name="ids" value={c.id} />
                <div className="flex flex-wrap gap-2">
                  {canAsk(c) && <SubmitButton name="do" value="ask" variant="secondary" pendingLabel="Sending…">{c.consentAskedAt ? "Ask again" : "Ask for consent"}</SubmitButton>}
                  {canCheck(c) && !c.joinedAt && <SubmitButton name="do" value="check" pendingLabel="Running the health check…">{c.audit ? "Run the health check again" : "Run the health check"}</SubmitButton>}
                  {canSend(c) && <SubmitButton name="do" value="send" variant="secondary" pendingLabel="Sending…">{c.resultsSentAt ? "Send results again" : "Send results"}</SubmitButton>}
                </div>
              </ActionForm>
            )}
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Health check"
          sub={c.audit ? `Run on ${formatDate(c.audit.at)}${c.resultsSentAt ? `. Results sent on ${formatDate(c.resultsSentAt)}.` : ". Not sent to the client yet."}` : undefined}
          action={c.audit ? <Score client={c} /> : undefined}
        />
        <div className="px-5 pb-5 text-sm">
          {c.auditDetail ? (
            <>
              {c.audit?.sample && (
                <div className="mb-3">
                  <Notice tone="warn">Sample data: Companies House isn&apos;t connected, so these findings are made up to show how it works.</Notice>
                </div>
              )}
              {c.auditDetail.summary && <p className="mb-3">{c.auditDetail.summary}</p>}
              <ul className="divide-y divide-line">
                {c.auditDetail.findings.map((f, i) => (
                  <li key={i} className="py-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <b>{f.title}</b> <Badge tone={SEVERITY[f.severity].tone}>{SEVERITY[f.severity].label}</Badge>
                      <span className="text-[12px] text-muted">{pillar(f.pillar)}</span>
                    </div>
                    <p className="text-muted">{f.detail}</p>
                    <p className="mt-0.5"><span className="text-muted">What to do:</span> {f.action}</p>
                  </li>
                ))}
                {!c.auditDetail.findings.length && <li className="py-2.5 text-muted">Nothing to fix from public data.</li>}
              </ul>
            </>
          ) : (
            <p className="text-muted">
              {c.consent?.granted ? "Not run yet." : "A health check runs only once the client has agreed."}
            </p>
          )}
        </div>
      </Card>

      <details className="rounded-2xl border border-line p-4 text-sm">
        <summary className="cursor-pointer font-semibold">Remove this client</summary>
        <p className="mt-2 text-muted">This deletes them from your list, with their health check and consent record.{c.joinedAt ? " You'll no longer be credited for their work." : ""}</p>
        <ActionForm action={removeClientAction} className="mt-3">
          <input type="hidden" name="id" value={c.id} />
          <SubmitButton variant="secondary" pendingLabel="Removing…">Yes, remove {c.name}</SubmitButton>
        </ActionForm>
      </details>
      <p><Link href="/practice/clients" className="text-sm text-muted underline underline-offset-2">Back to the client book</Link></p>
    </div>
  );
}

export default function ClientPage(props: PageProps<"/practice/clients/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Client params={props.params} />
    </Suspense>
  );
}
