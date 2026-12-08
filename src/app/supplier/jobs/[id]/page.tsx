import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PriceWithFee } from "@/components/price-with-fee";
import { ChangeHistory, ChangeProposal, DiffBlock, ScopeCard } from "@/components/procurement";
import { Badge, Card, CardHeader, Disclosure, Field, Input, Notice, Skeleton, Textarea } from "@/components/ui";
import {
  MILESTONE_LABEL,
  canSubmitMilestone,
  categoryLabel,
  clientChangeCount,
  formatDate,
  gbp,
  pendingChanges,
  reworkCount,
  today,
} from "@/lib/procurement/domain";
import { raiseChangeAction, respondChangeAction, submitMilestoneAction } from "../../actions";
import { loadSupplier } from "../../_data";

export const metadata: Metadata = { title: "Job" };

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

async function Job({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { work } = await loadSupplier();
  const w = work.find((x) => x.id === id);
  if (!w) notFound();
  if (!w.job) redirect(`/supplier/quotes/${w.id}`);
  const j = w.job;
  const underway = w.status === "underway";
  const rework = reworkCount(j.returns);
  const fromCustomer = pendingChanges(j.changes, "customer");
  const fromMe = pendingChanges(j.changes, "supplier");
  const lastReturn = (milestoneId: string) => [...j.returns].reverse().find((e) => e.milestoneId === milestoneId);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/supplier/jobs" className="text-sm text-muted hover:underline">← All jobs</Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-[26px] font-extrabold tracking-tight">{w.title}</h1>
          <Badge tone={underway ? "warn" : "good"}>{underway ? "Underway" : "Completed"}</Badge>
          {w.scopeType === "standard" && <Badge>Pre-agreed order</Badge>}
        </div>
        <p className="mt-1 text-muted">
          {categoryLabel(w.category)} · {j.customerName} · {gbp(j.supplierPrice)} · Due {formatDate(j.finishDate)}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="Delivery" action={underway && today() > j.finishDate ? <Badge tone="bad">Overdue</Badge> : undefined} />
            <div className="space-y-5 p-5">
              <div className="flex flex-wrap justify-between gap-3 text-sm">
                <span>
                  Your price <b>{gbp(j.supplierPrice)}</b>
                  {j.baselineSupplierPrice !== j.supplierPrice && <span className="text-muted"> (originally {gbp(j.baselineSupplierPrice)})</span>}
                  <span className="text-muted"> · customer pays {gbp(j.customerPrice)}</span>
                </span>
                <span>
                  {formatDate(j.startDate)} → <b>{formatDate(j.finishDate)}</b>
                  {j.baselineFinishDate !== j.finishDate && <span className="text-muted"> (originally {formatDate(j.baselineFinishDate)})</span>}
                </span>
              </div>

              {underway && fromCustomer.length > 0 && (
                <div className="space-y-3 rounded-xl border border-warn/40 bg-warn-soft p-4">
                  <h2 className="text-sm font-semibold">Client change request: your decision needed</h2>
                  {fromCustomer.map((c) => (
                    <ChangeProposal key={c.id} change={c} agreedPrice={j.supplierPrice} agreedFinish={j.finishDate}>
                      {c.newPrice != null && <p className="text-[12.5px] text-muted">Prices here are yours, before the SMB fee.</p>}
                      <ActionForm action={respondChangeAction} className="flex flex-wrap gap-2">
                        <input type="hidden" name="requestId" value={w.id} />
                        <input type="hidden" name="changeId" value={c.id} />
                        <SubmitButton size="sm" name="decision" value="approve">Accept</SubmitButton>
                        <SubmitButton size="sm" variant="secondary" name="decision" value="reject">Reject</SubmitButton>
                      </ActionForm>
                    </ChangeProposal>
                  ))}
                </div>
              )}
              {underway && fromMe.length > 0 && <Notice tone="neutral">Your change request is waiting for the customer’s answer.</Notice>}

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">Milestones</h2>
                  {rework ? <Badge tone="bad">{plural(rework, "rework")}</Badge> : <span className="text-[13px] text-good">No rework</span>}
                </div>
                {underway && <p className="text-[13px] text-muted">Mark each milestone complete when you’ve delivered it. The client will then accept or return it.</p>}
                <ul className="space-y-2">
                  {j.milestones.map((m) => {
                    const label = MILESTONE_LABEL[m.status];
                    const rw = reworkCount(j.returns, m.id);
                    const cc = clientChangeCount(j.returns, m.id);
                    const ret = m.status === "returned" ? lastReturn(m.id) : undefined;
                    return (
                      <li key={m.id} className="rounded-xl border border-line p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{m.label}</span>
                          <Badge tone={label.tone}>{label.label}</Badge>
                          {rw > 0 && <Badge tone="bad">Rework logged</Badge>}
                          {cc > 0 && <Badge tone="warn">Client change</Badge>}
                        </div>
                        {ret && (
                          <p className="mt-1 text-[13px]">
                            <b>Returned {formatDate(ret.createdAt)}</b> ({ret.category === "supplier_error" ? "doesn’t meet the agreed criteria" : "new client requirement"}): {ret.reason}
                          </p>
                        )}
                        {m.note && m.status !== "returned" && <p className="mt-1 text-[13px] text-muted">Your note: {m.note}</p>}
                        {underway && canSubmitMilestone(m) && (
                          <ActionForm action={submitMilestoneAction} className="mt-2 flex flex-wrap items-end gap-2">
                            <input type="hidden" name="requestId" value={w.id} />
                            <input type="hidden" name="milestoneId" value={m.id} />
                            <div className="min-w-56 flex-1">
                              <Field label="Note for the customer (optional)" htmlFor={`note-${m.id}`}>
                                <Input id={`note-${m.id}`} name="note" maxLength={1000} placeholder="e.g. Files are in the shared folder" />
                              </Field>
                            </div>
                            <SubmitButton size="sm" pendingLabel="Saving…">Mark complete</SubmitButton>
                          </ActionForm>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>

              <ChangeHistory changes={j.changes} viewer="supplier" />

              {underway && (
                <Disclosure summary="Request a change from the client">
                  <ActionForm action={raiseChangeAction} className="space-y-3">
                    <input type="hidden" name="requestId" value={w.id} />
                    <p className="text-[13px] text-muted">The client must approve before the price or dates change.</p>
                    <Field label="What needs to change?" htmlFor="sc-desc">
                      <Textarea id="sc-desc" name="description" rows={2} required minLength={5} maxLength={2000} placeholder="e.g. Scope expanded. Proposing +£200." />
                    </Field>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <PriceWithFee id="sc-price" name="newPrice" label="New price (£)" hint="Your new total price. Leave blank if unchanged." markupPct={j.markupPct} />
                      <Field label="New finish date" hint="Leave blank if unchanged" htmlFor="sc-finish">
                        <Input id="sc-finish" name="newFinish" type="date" min={today()} />
                      </Field>
                    </div>
                    <SubmitButton pendingLabel="Sending…">Send change request</SubmitButton>
                  </ActionForm>
                </Disclosure>
              )}

              {w.status === "completed" && j.rating && (
                <p className="rounded-xl bg-good-soft px-4 py-3 text-sm">
                  Signed off {formatDate(j.completedAt)} · Time {j.rating.time} / 5 · Cost {j.rating.cost} / 5 · Quality {j.rating.quality} / 5 ·{" "}
                  {j.rating.onTime ? "Delivered on time" : "Delivered late"}
                  {j.rating.comment && <><br />“{j.rating.comment}”</>}
                </p>
              )}
            </div>
          </Card>
          {w.base && <DiffBlock base={w.base} scope={w.scope} audience="supplier" />}
        </div>
        <aside>
          <ScopeCard
            scope={w.scope}
            footer={
              j.termsAcceptance && (
                <div className="border-t border-line pt-3 text-[13px]">
                  <h3 className="font-semibold">Terms accepted</h3>
                  {j.termsAcceptance.termsId && <p>Your terms of business accepted</p>}
                  {j.termsAcceptance.elId && <p>Engagement letter acknowledged</p>}
                  <p className="text-muted">{formatDate(j.termsAcceptance.acceptedAt)}</p>
                </div>
              )
            }
          />
        </aside>
      </div>
    </div>
  );
}

export default function JobPage({ params }: PageProps<"/supplier/jobs/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Job params={params} />
    </Suspense>
  );
}
