import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ChangeHistory, ChangeProposal, DiffBlock, ScopeCard, ScoreInput, TermsDoc } from "@/components/procurement";
import { Badge, ButtonLink, Card, CardHeader, Disclosure, Field, Input, Notice, RadioCard, Skeleton, Table, Textarea, Tracker } from "@/components/ui";
import {
  CRITERIA,
  MILESTONE_LABEL,
  allAccepted,
  canReturnMilestone,
  categoryLabel,
  clientChangeCount,
  formatDate,
  gbp,
  normaliseWeights,
  pendingChanges,
  reworkCount,
  scoreQuotes,
  stage,
  termsSideBySide,
  timeStatus,
  today,
  trackerSteps,
  type ProcurementRequest,
  type Supplier,
} from "@/lib/procurement/domain";
import { pipelineStage, recordScores } from "@/lib/dashboard/domain";
import { getRepo, type ProcurementRepo } from "@/lib/procurement/repo";
import { requireCustomer } from "@/lib/session";
import {
  acceptMilestoneAction,
  cancelAction,
  raiseChangeAction,
  respondChangeAction,
  returnMilestoneAction,
  signOffAction,
} from "../../actions";
import { CompareTerms, ExplainQuotes } from "./ai-panels";

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

async function RequestDetail({ params, searchParams }: PageProps<"/procurement/requests/[id]">) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const repo = await getRepo(await requireCustomer());
  const [r, suppliers] = await Promise.all([repo.getRequest(id), repo.listSuppliers()]);
  if (!r) notFound();

  const st = stage(r);
  const isStd = r.scopeType === "standard";
  const awarded = suppliers.find((s) => s.id === r.awardedTo);
  const sent = typeof sp.sent === "string" ? Number(sp.sent) : 0;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/procurement/requests" className="text-sm text-muted hover:underline">← All requests</Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-[26px] font-extrabold tracking-tight">{r.title}</h1>
          <Badge tone={st.tone}>{st.label}</Badge>
        </div>
        <p className="mt-1 text-muted">
          {categoryLabel(r.category)} · Budget {gbp(r.budget)} · Needed by {formatDate(r.neededBy)}
        </p>
      </div>

      {sent > 0 && r.status === "quotes" && <Notice tone="good">Sent to {plural(sent, "supplier")}. Quotes are due by {formatDate(r.quoteDeadline)}.</Notice>}
      {sp.ordered && r.status === "underway" && <Notice tone="good">Order placed. {awarded?.name ?? "The supplier"} has been told and will start the work.</Notice>}
      {sp.awarded && r.status === "underway" && <Notice tone="good">Awarded to {awarded?.name ?? "the supplier"}. We’ve told them, and the other suppliers can see it’s closed.</Notice>}

      {r.status !== "cancelled" ? (
        <Tracker steps={trackerSteps(r.scopeType)} index={st.index} />
      ) : (
        <Notice tone="neutral">This request was cancelled.</Notice>
      )}
      {r.status !== "cancelled" && <RecordScores r={r} />}

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-6">
          {(r.status === "underway" || r.status === "completed") && <Delivery r={r} supplier={awarded} />}
          {isStd ? (
            <Card className="p-5">
              <h2 className="mb-1 text-[15px] font-semibold">Standard order</h2>
              <p className="text-sm">
                {r.base?.name ?? "Standard package"} at the pre-agreed price of {gbp(r.awardedPrice)}. No quotes were needed: {awarded?.name ?? "the supplier"} was assigned automatically.
              </p>
            </Card>
          ) : (
            <>
              {r.base && <DiffBlock base={r.base} scope={r.scope} audience="customer" />}
              <Quotes r={r} suppliers={suppliers} />
              <TermsCompare r={r} suppliers={suppliers} repo={repo} />
              <SuppliersAsked r={r} suppliers={suppliers} />
            </>
          )}
          {r.status === "quotes" && (
            <Disclosure summary="Cancel this request">
              <ActionForm action={cancelAction} className="space-y-3">
                <input type="hidden" name="requestId" value={r.id} />
                <p className="text-sm">The suppliers you asked will see the request is closed. This can’t be undone.</p>
                <SubmitButton variant="secondary" pendingLabel="Cancelling…">Cancel request</SubmitButton>
              </ActionForm>
            </Disclosure>
          )}
        </div>
        <aside aria-label="Scope">
          <ScopeCard
            scope={r.scope}
            footer={
              <>
                {r.quoteDeadline && !isStd && <p className="text-[13px] text-muted">Quotes due {formatDate(r.quoteDeadline)}</p>}
                {r.termsAcceptance && (
                  <div className="border-t border-line pt-3 text-[13px]">
                    <h3 className="font-semibold">Terms accepted</h3>
                    {r.termsAcceptance.termsId && <p>Terms of business accepted</p>}
                    {r.termsAcceptance.elId && <p>Engagement letter acknowledged</p>}
                    <p className="text-muted">{formatDate(r.termsAcceptance.acceptedAt)}</p>
                  </div>
                )}
              </>
            }
          />
        </aside>
      </div>
    </div>
  );
}

/** Level 3 of the customer dashboard: the job's stage and its Time, Cost, Quality and Satisfaction. */
function RecordScores({ r }: { r: ProcurementRequest }) {
  const now = today();
  return (
    <Card aria-label="Scores" className="overflow-hidden">
      <CardHeader
        title="Time, cost, quality and satisfaction"
        sub={<>On your dashboard as <strong>{pipelineStage(r, now)}</strong></>}
        action={<Link href="/dashboard/pipeline" className="text-sm text-muted underline underline-offset-2">Dashboard</Link>}
      />
      <dl className="grid grid-cols-2 gap-px bg-line lg:grid-cols-4">
        {recordScores(r, now).map((x) => (
          <div key={x.label} className="bg-bg px-5 py-3">
            <dt className="text-[12.5px] text-muted">{x.label}</dt>
            <dd className="text-lg font-bold">{x.value}</dd>
            <dd className="text-[12px] text-muted">{x.note}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function Quotes({ r, suppliers }: { r: ProcurementRequest; suppliers: Supplier[] }) {
  const scored = scoreQuotes(r, suppliers);
  const w = normaliseWeights(r.weights);
  const canAward = r.status === "quotes";
  const terms = termsSideBySide(r.quotes, [], suppliers, r.category);
  return (
    <Card>
      <CardHeader title="Quotes" sub={r.status === "quotes" ? `Due ${formatDate(r.quoteDeadline)}` : undefined} />
      {scored.length > 1 && canAward && (
        <div className="border-b border-line px-5 py-3">
          <ExplainQuotes requestId={r.id} />
        </div>
      )}
      {scored.length ? (
        <Table head={["Supplier", "Price", "Dates", ...CRITERIA.map(([k, l]) => `${l} ${Math.round(w[k])}%`), "Score", ...(canAward ? ["Terms", ""] : [])]}>
          {scored.map((q, i) => {
            const t = terms.find((x) => x.supplierId === q.supplierId);
            const hasTerms = Boolean(q.termsId || q.elId);
            return (
              <tr key={q.supplierId} className={i === 0 ? "bg-good-soft/40" : ""}>
                <td>
                  <div className="font-semibold">
                    {q.supplierName} {i === 0 && <Badge tone="good">Best match</Badge>}
                  </div>
                  {q.notes && <div className="max-w-56 text-[12.5px] text-muted">{q.notes}</div>}
                  {!q.onTime && <div className="text-[12.5px] text-muted">Sent after the deadline</div>}
                </td>
                <td className="font-semibold">{gbp(q.price)}</td>
                <td className="text-[13px] whitespace-nowrap">{formatDate(q.startDate)} → {formatDate(q.finishDate)}</td>
                {CRITERIA.map(([k]) => <td key={k} className="text-muted">{q.scores[k]}</td>)}
                <td className="text-lg font-extrabold">{q.total}</td>
                {canAward && (
                  <>
                    <td className="space-x-1 whitespace-nowrap">
                      {q.termsId ? <Badge tone="good">T&amp;Cs</Badge> : <Badge>No T&amp;Cs</Badge>}
                      {q.elId ? <Badge tone="good">EL</Badge> : t?.elMissing && <Badge tone="warn">EL missing</Badge>}
                    </td>
                    <td>
                      <ButtonLink size="sm" variant={i === 0 ? "primary" : "secondary"} href={`/procurement/requests/${r.id}/award/${q.supplierId}`}>
                        {hasTerms ? "Review T&Cs" : "Award"}
                      </ButtonLink>
                    </td>
                  </>
                )}
              </tr>
            );
          })}
        </Table>
      ) : (
        <p className="px-5 py-4 text-sm text-muted">
          {r.status === "quotes" ? `No quotes yet. Suppliers have until ${formatDate(r.quoteDeadline)}.` : "No quotes were received."}
        </p>
      )}
      {scored.length > 0 && (
        <p className="px-5 pb-4 text-[12.5px] text-muted">
          Scores out of 100. Cost: cheapest quote scores 100. Time: 10 points off per day past your needed-by date. Quality and satisfaction: the supplier’s track record on SMB.
        </p>
      )}
    </Card>
  );
}

async function TermsCompare({ r, suppliers, repo }: { r: ProcurementRequest; suppliers: Supplier[]; repo: ProcurementRepo }) {
  if (r.status !== "quotes" || !r.quotes.length) return null;
  const docs = await repo.getTerms(r.quotes.flatMap((q) => [q.termsId, q.elId]).filter((x): x is string => !!x));
  const rows = termsSideBySide(r.quotes, docs, suppliers, r.category);
  return (
    <Card>
      <CardHeader title="Terms of business" sub="What each supplier sent with their quote. You accept them when you award." />
      <div className="grid gap-4 p-5 md:grid-cols-2">
        {rows.map((row) => (
          <div key={row.supplierId} className="space-y-2">
            <h3 className="text-sm font-semibold">
              {row.supplierName}
              {row.terms && <span className="font-normal text-muted"> · v{row.terms.version}</span>}
            </h3>
            {row.terms ? <TermsDoc terms={row.terms} /> : <Notice>No terms of business provided with this quote.</Notice>}
            {row.el && <p className="text-[13px]">Letter of engagement v{row.el.version} included.</p>}
            {row.elMissing && <Notice>No letter of engagement. This is regulated work, so ask for one.</Notice>}
          </div>
        ))}
      </div>
      {rows.some((x) => x.terms) && (
        <div className="border-t border-line px-5 py-3">
          <CompareTerms requestId={r.id} />
        </div>
      )}
    </Card>
  );
}

function SuppliersAsked({ r, suppliers }: { r: ProcurementRequest; suppliers: Supplier[] }) {
  if (!r.invites.length) return null;
  return (
    <Card>
      <CardHeader title="Suppliers asked" />
      <Table head={["Supplier", "Status", "Why they were picked"]}>
        {r.invites.map((iv) => {
          const quoted = r.quotes.some((q) => q.supplierId === iv.supplierId);
          const status = quoted ? "Quoted" : iv.status;
          return (
            <tr key={iv.supplierId}>
              <td>{suppliers.find((s) => s.id === iv.supplierId)?.name ?? "Unknown supplier"}</td>
              <td><Badge tone={status === "Quoted" ? "good" : status === "Declined" ? "bad" : "neutral"}>{status}</Badge></td>
              <td className="text-[13px] text-muted">{iv.reason ?? ""}</td>
            </tr>
          );
        })}
      </Table>
    </Card>
  );
}

function Delivery({ r, supplier }: { r: ProcurementRequest; supplier: Supplier | undefined }) {
  const underway = r.status === "underway";
  const ts = timeStatus(r);
  const rework = reworkCount(r.returns);
  const approved = r.changes.filter((c) => c.status === "approved").length;
  const fromSupplier = pendingChanges(r.changes, "supplier");
  const fromMe = pendingChanges(r.changes, "customer");
  const ready = r.milestones.length > 0 && allAccepted(r.milestones);

  return (
    <Card aria-label="Delivery">
      <CardHeader title="Delivery" action={underway ? <Badge tone={ts.tone}>{ts.label}</Badge> : undefined} />
      <div className="space-y-5 p-5">
        <div className="flex flex-wrap justify-between gap-3 text-sm">
          <span>
            {supplier?.name ?? "Supplier"} · <b>{gbp(r.awardedPrice)}</b>
            {r.baselinePrice != null && r.baselinePrice !== r.awardedPrice && <span className="text-muted"> (originally {gbp(r.baselinePrice)})</span>}
            {approved > 0 && <> <Badge tone="good">{plural(approved, "change")} approved</Badge></>}
          </span>
          <span>
            {formatDate(r.startDate)} → <b>{formatDate(r.finishDate)}</b>
            {r.baselineFinishDate && r.finishDate !== r.baselineFinishDate && <span className="text-muted"> (originally {formatDate(r.baselineFinishDate)})</span>}
          </span>
        </div>

        {underway && fromSupplier.length > 0 && (
          <div className="space-y-3 rounded-xl border border-warn/40 bg-warn-soft p-4">
            <h3 className="text-sm font-semibold">Change request from the supplier: your decision needed</h3>
            {fromSupplier.map((c) => (
              <ChangeProposal key={c.id} change={c} agreedPrice={r.awardedPrice ?? 0} agreedFinish={r.finishDate ?? ""}>
                <ActionForm action={respondChangeAction} className="flex flex-wrap gap-2">
                  <input type="hidden" name="requestId" value={r.id} />
                  <input type="hidden" name="changeId" value={c.id} />
                  <SubmitButton size="sm" name="decision" value="approve">Accept</SubmitButton>
                  <SubmitButton size="sm" variant="secondary" name="decision" value="reject">Reject</SubmitButton>
                </ActionForm>
              </ChangeProposal>
            ))}
          </div>
        )}
        {underway && fromMe.length > 0 && (
          <Notice tone="neutral">Your change request is waiting for the supplier’s answer. Nothing changes until they agree.</Notice>
        )}

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Milestones</h3>
            {rework ? <Badge tone="bad">{plural(rework, "rework event")} logged</Badge> : <span className="text-[13px] text-good">No rework events</span>}
          </div>
          <ul className="space-y-2">
            {r.milestones.map((m) => {
              const rw = reworkCount(r.returns, m.id);
              const cc = clientChangeCount(r.returns, m.id);
              const label = MILESTONE_LABEL[m.status];
              return (
                <li key={m.id} className="rounded-xl border border-line p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{m.label}</span>
                    <Badge tone={label.tone}>{label.label}</Badge>
                    {rw > 0 && <Badge tone="bad">{rw} rework</Badge>}
                    {cc > 0 && <Badge tone="warn">Client change</Badge>}
                    {underway && m.status === "submitted" && (
                      <ActionForm action={acceptMilestoneAction} className="ml-auto">
                        <input type="hidden" name="milestoneId" value={m.id} />
                        <SubmitButton size="sm" pendingLabel="Accepting…">Accept</SubmitButton>
                      </ActionForm>
                    )}
                  </div>
                  {m.note && <p className="mt-1 text-[13px] text-muted">Supplier’s note: {m.note}</p>}
                  {underway && canReturnMilestone(m) && (
                    <div className="mt-2">
                      <Disclosure summary="Return for revision">
                        <ActionForm action={returnMilestoneAction} className="space-y-3">
                          <input type="hidden" name="requestId" value={r.id} />
                          <input type="hidden" name="milestoneId" value={m.id} />
                          <fieldset className="space-y-2">
                            <legend className="mb-1 text-[13px] font-semibold">Why are you returning this milestone?</legend>
                            <RadioCard name="category" value="supplier_error" title="Supplier error" required>
                              The deliverable doesn’t meet the agreed acceptance criteria. Logs a rework event against this supplier’s quality KPI.
                            </RadioCard>
                            <RadioCard name="category" value="client_change" title="New client requirement">
                              You want something different from what was originally scoped. No quality penalty for the supplier.
                            </RadioCard>
                          </fieldset>
                          <Field label="Brief reason (required)" htmlFor={`reason-${m.id}`}>
                            <Textarea id={`reason-${m.id}`} name="reason" rows={2} required minLength={5} maxLength={1000} placeholder="e.g. The NDA template is missing the IP assignment clause agreed in the scope." />
                          </Field>
                          <SubmitButton pendingLabel="Logging…">Log return</SubmitButton>
                        </ActionForm>
                      </Disclosure>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        <ChangeHistory changes={r.changes} viewer="customer" />

        {underway && (
          <Disclosure summary="Raise change request">
            <ActionForm action={raiseChangeAction} className="space-y-3">
              <input type="hidden" name="requestId" value={r.id} />
              <p className="text-[13px] text-muted">Use this when the agreed scope, price or timeline needs to change. The supplier will be notified.</p>
              <Field label="What’s changing and why?" htmlFor="cc-desc">
                <Textarea id="cc-desc" name="description" rows={3} required minLength={5} maxLength={2000} placeholder="e.g. Additional contract now needed. Proposing +£150 and 2 extra days." />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="New total price (£)" hint="Leave blank if unchanged" htmlFor="cc-price">
                  <Input id="cc-price" name="newPrice" type="number" min={1} step="0.01" placeholder={String(r.awardedPrice ?? "")} />
                </Field>
                <Field label="New finish date" hint="Leave blank if unchanged" htmlFor="cc-finish">
                  <Input id="cc-finish" name="newFinish" type="date" min={today()} />
                </Field>
              </div>
              <SubmitButton pendingLabel="Sending…">Submit change request</SubmitButton>
            </ActionForm>
          </Disclosure>
        )}

        {underway &&
          (ready ? (
            <Disclosure summary="Mark as complete" open>
              <ActionForm action={signOffAction} className="space-y-4">
                <input type="hidden" name="requestId" value={r.id} />
                <div>
                  <h3 className="font-semibold">Sign off and rate</h3>
                  <p className="text-[13px] text-muted">
                    Rate each of the three KPIs separately. Whether it was on time is worked out from the agreed finish date, and returns logged above feed the quality score automatically.
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <ScoreInput name="time" label="Time delivery: satisfied?" />
                  <ScoreInput name="cost" label="Cost: transparent and predictable?" />
                  <ScoreInput name="quality" label="Quality of the work" />
                </div>
                <p className="text-[13px]">
                  {rework ? (
                    <><b>{plural(rework, "rework event")} logged.</b> These feed the objective quality score, so you don’t need to adjust your quality rating for them.</>
                  ) : (
                    "No rework events on this job: the supplier hit the brief first time."
                  )}
                </p>
                <Field label="Comment" hint="Optional. The supplier sees this." htmlFor="so-comment">
                  <Textarea id="so-comment" name="comment" rows={2} maxLength={1000} />
                </Field>
                <SubmitButton pendingLabel="Signing off…">Sign off</SubmitButton>
              </ActionForm>
            </Disclosure>
          ) : (
            <p className="text-[13px] text-muted">You can sign off once every milestone is accepted.</p>
          ))}

        {r.status === "completed" && r.rating && (
          <p className="rounded-xl bg-good-soft px-4 py-3 text-sm">
            Signed off {formatDate(r.completedAt)} · Time {r.rating.time} / 5 · Cost {r.rating.cost} / 5 · Quality {r.rating.quality} / 5 ·{" "}
            {r.rating.onTime ? "Delivered on time" : "Delivered late"} · {rework ? <b>{plural(rework, "rework event")} logged</b> : "No rework events"}
          </p>
        )}
      </div>
    </Card>
  );
}

export default function RequestPage(props: PageProps<"/procurement/requests/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="h-[480px]" />}>
      <RequestDetail {...props} />
    </Suspense>
  );
}
