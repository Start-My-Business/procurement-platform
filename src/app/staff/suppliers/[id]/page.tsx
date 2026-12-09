import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DocRow, DocSection, DocumentsTable, KpiTargets, ServiceCheckboxes } from "@/components/compliance";
import { KpiCards } from "@/components/procurement";
import { Badge, Card, CardHeader, Disclosure, Field, Input, LinkTabs, Notice, ScoreRing, Select, Skeleton, Textarea } from "@/components/ui";
import { approvalProblems, checklist, codeAccepted, complianceScore, panelState, type ComplianceDoc, type ComplianceProfile, type Line } from "@/lib/compliance/domain";
import { getStaffComplianceRepo } from "@/lib/compliance/repo";
import { REQUIREMENTS, suggestTier, TIER_LABEL, TIERS } from "@/lib/compliance/requirements";
import { formatDateTime } from "@/lib/platform/domain";
import { formatDate, today } from "@/lib/procurement/domain";
import { getStaffProcurementRepo } from "@/lib/procurement/repo";
import { requireStaff } from "@/lib/session";
import {
  addNoteAction,
  approveSupplierAction,
  reinstateAction,
  reviewDocumentAction,
  sendInviteAction,
  setServicesAction,
  setTierAction,
  suspendAction,
} from "../actions";

export const metadata: Metadata = { title: "Supplier" };

const TABS = ["checklist", "documents", "kpis", "history"] as const;
type Tab = (typeof TABS)[number];

/** Verify (with the expiry and cover read from the certificate) or reject with a reason. */
function ReviewForm({ doc }: { doc: ComplianceDoc }) {
  const req = REQUIREMENTS[doc.requirement];
  return (
    <div className="rounded-xl border border-brand/40 bg-brand-soft/40 p-3">
      <div className="mb-2 text-[13px] font-semibold">Check this upload (submitted {formatDate(doc.uploadedAt)})</div>
      <ActionForm action={reviewDocumentAction} className="space-y-3">
        <input type="hidden" name="docId" value={doc.id} />
        {req.kind === "insurance" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Cover on the certificate (£)" htmlFor={`rc-${doc.id}`}>
              <Input id={`rc-${doc.id}`} name="cover" type="number" min={0} step={1} defaultValue={doc.cover ?? undefined} />
            </Field>
            <Field label="Expiry on the certificate" htmlFor={`re-${doc.id}`}>
              <Input id={`re-${doc.id}`} name="expiresOn" type="date" defaultValue={doc.expiresOn ?? undefined} />
            </Field>
          </div>
        )}
        <Field label="Reason (needed to reject; the supplier sees it)" htmlFor={`rr-${doc.id}`}>
          <Input id={`rr-${doc.id}`} name="reason" maxLength={500} placeholder="e.g. Certificate is for a different company" />
        </Field>
        <div className="flex flex-wrap gap-2">
          <SubmitButton size="sm" name="decision" value="verify" pendingLabel="Saving…">Verify</SubmitButton>
          <SubmitButton size="sm" variant="secondary" name="decision" value="reject" pendingLabel="Saving…">Reject</SubmitButton>
        </div>
      </ActionForm>
    </div>
  );
}

function Checklist({ p, now }: { p: ComplianceProfile; now: string }) {
  const lines = checklist(p, now);
  const pendingFor = (l: Line) => p.docs.filter((d) => d.requirement === l.rule.id && d.status === "pending").sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))[0];
  const accepted = codeAccepted(p.code);
  return (
    <DocSection title="Compliance checklist" sub="Everything this supplier needs for the services they offer.">
      {lines.map((l) => {
        const pending = pendingFor(l);
        return (
          <DocRow key={l.rule.id} line={l} today={now}>
            {pending && <ReviewForm doc={pending} />}
          </DocRow>
        );
      })}
      <li className="flex flex-wrap items-start gap-3 px-5 py-4">
        <span aria-hidden className={`mt-1.5 size-2.5 shrink-0 rounded-full ${accepted ? "bg-good" : "bg-line"}`} />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">SMB Supplier Code of Conduct</span>
            <span className="text-xs font-semibold text-bad">Required</span>
            <Badge tone={accepted ? "good" : "neutral"}>{accepted ? "Confirmed" : "Not submitted"}</Badge>
          </div>
          {p.code && (
            <div className="text-[13px] text-muted">
              Version {p.code.version}, accepted {formatDate(p.code.acceptedAt)} by {p.code.signatoryName} ({p.code.signatoryTitle}) for {p.code.legalName}
              {p.code.companyNumber && `, company ${p.code.companyNumber}`}. {p.code.address}
            </div>
          )}
        </div>
      </li>
    </DocSection>
  );
}

async function Kpis({ id }: { id: string }) {
  const all = await (await getStaffProcurementRepo(await requireStaff())).listAllSuppliers();
  const s = all.find((x) => x.id === id);
  if (!s) return <p className="text-sm text-muted">No performance data yet.</p>;
  return (
    <div className="space-y-4">
      <KpiCards s={s} />
      <Card>
        <CardHeader title="KPI targets against actuals" sub={`Supplier Code, section 10.7. ${s.jobs} job${s.jobs === 1 ? "" : "s"} completed.`} />
        <KpiTargets k={s} />
      </Card>
    </div>
  );
}

async function History({ id }: { id: string }) {
  const repo = await getStaffComplianceRepo(await requireStaff());
  const [history, notes] = await Promise.all([repo.history(id), repo.notes(id)]);
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader title="Audit log" sub="Every upload, check and decision." />
        {history.length ? (
          <ol className="divide-y divide-line">
            {history.map((h, i) => (
              <li key={i} className="px-5 py-3 text-sm">
                <div>{h.text}</div>
                <div className="text-[12.5px] text-muted">{formatDateTime(h.at)} · {h.actor}</div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="px-5 py-4 text-sm text-muted">Nothing yet.</p>
        )}
      </Card>
      <Card>
        <CardHeader title="Staff notes" sub="Only SMB staff see these." />
        <ActionForm action={addNoteAction} className="space-y-3 border-b border-line p-5">
          <input type="hidden" name="supplierId" value={id} />
          <Field label="Add a note" htmlFor="note">
            <Textarea id="note" name="body" required maxLength={2000} rows={3} className="min-h-0" />
          </Field>
          <SubmitButton size="sm" variant="secondary" pendingLabel="Saving…">Save note</SubmitButton>
        </ActionForm>
        {notes.length ? (
          <ul className="divide-y divide-line">
            {notes.map((n) => (
              <li key={n.id} className="px-5 py-3 text-sm">
                <p className="whitespace-pre-wrap">{n.body}</p>
                <div className="text-[12.5px] text-muted">{formatDateTime(n.at)} · {n.by}</div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-4 text-sm text-muted">No notes yet.</p>
        )}
      </Card>
    </div>
  );
}

function Actions({ p, now }: { p: ComplianceProfile; now: string }) {
  const problems = approvalProblems(p, now);
  return (
    <div className="space-y-4">
      {!p.approved ? (
        <Card>
          <CardHeader title="Approve for the panel" />
          <div className="space-y-3 p-5">
            {problems.length ? (
              <>
                <p className="text-sm">Can’t approve yet:</p>
                <ul className="list-disc space-y-0.5 pl-5 text-[13px]">{problems.map((x) => <li key={x}>{x}</li>)}</ul>
              </>
            ) : (
              <Notice tone="good">Every required document is verified and the Code is accepted.</Notice>
            )}
            <ActionForm action={approveSupplierAction} className="space-y-3">
              <input type="hidden" name="supplierId" value={p.supplierId} />
              <Field label="Tier" hint={`Suggested from their services: ${TIER_LABEL[suggestTier(p.categories)]}.`} htmlFor="approve-tier">
                <Select id="approve-tier" name="tier" defaultValue={p.tier ?? suggestTier(p.categories)}>
                  {TIERS.map((t) => <option key={t} value={t}>{TIER_LABEL[t]}</option>)}
                </Select>
              </Field>
              <SubmitButton pendingLabel="Approving…">Approve and add to the matching pool</SubmitButton>
            </ActionForm>
          </div>
        </Card>
      ) : (
        <Card>
          <CardHeader title="Panel" />
          <div className="space-y-4 p-5">
            <ActionForm action={setTierAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="supplierId" value={p.supplierId} />
              <Field label="Tier" htmlFor="tier">
                <Select id="tier" name="tier" defaultValue={p.tier ?? suggestTier(p.categories)}>
                  {TIERS.map((t) => <option key={t} value={t}>{TIER_LABEL[t]}</option>)}
                </Select>
              </Field>
              <SubmitButton size="sm" variant="secondary" pendingLabel="Saving…">Save tier</SubmitButton>
            </ActionForm>
            {p.suspendedAt ? (
              <ActionForm action={reinstateAction} className="space-y-2">
                <input type="hidden" name="supplierId" value={p.supplierId} />
                <p className="text-sm">Suspended on {formatDate(p.suspendedAt)}{p.suspendedReason && `: ${p.suspendedReason}`}.</p>
                <SubmitButton size="sm" pendingLabel="Reinstating…">Reinstate</SubmitButton>
              </ActionForm>
            ) : (
              <Disclosure summary="Suspend from new requests">
                <ActionForm action={suspendAction} className="space-y-3">
                  <input type="hidden" name="supplierId" value={p.supplierId} />
                  <Field label="Reason (the supplier sees it)" htmlFor="suspend-reason">
                    <Textarea id="suspend-reason" name="reason" required minLength={5} maxLength={500} rows={2} className="min-h-0" />
                  </Field>
                  <p className="text-[12.5px] text-muted">Jobs already underway carry on.</p>
                  <SubmitButton size="sm" variant="secondary" pendingLabel="Suspending…">Suspend</SubmitButton>
                </ActionForm>
              </Disclosure>
            )}
          </div>
        </Card>
      )}

      <Card>
        <CardHeader title="Contact" />
        <div className="space-y-3 p-5 text-sm">
          <p>{p.contactEmail ?? <span className="text-muted">No contact email</span>}</p>
          {p.hasAccount ? (
            <p className="text-muted">Signs in to the supplier portal.</p>
          ) : (
            <ActionForm action={sendInviteAction} className="space-y-2">
              <input type="hidden" name="supplierId" value={p.supplierId} />
              <p className="text-muted">{p.invitedAt ? `Invited on ${formatDate(p.invitedAt)}; not joined yet.` : "Not invited yet."}</p>
              <SubmitButton size="sm" variant="secondary" pendingLabel="Sending…">{p.invitedAt ? "Send the invitation again" : "Send invitation"}</SubmitButton>
            </ActionForm>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader title="Services" sub="Changing services changes the documents they need." />
        <div className="p-5">
          <Disclosure summary={p.categories.join(", ") || "No services yet"}>
            <ActionForm action={setServicesAction} className="space-y-3">
              <input type="hidden" name="supplierId" value={p.supplierId} />
              <ServiceCheckboxes selected={p.categories} legend="Services" />
              <SubmitButton size="sm" variant="secondary" pendingLabel="Saving…">Save services</SubmitButton>
            </ActionForm>
          </Disclosure>
        </div>
      </Card>
    </div>
  );
}

async function Detail({ params, searchParams }: PageProps<"/staff/suppliers/[id]">) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const repo = await getStaffComplianceRepo(await requireStaff());
  const p = await repo.getProfile(id);
  if (!p) notFound();
  const now = today();
  const tab: Tab = (TABS as readonly string[]).includes(String(sp.tab)) ? (sp.tab as Tab) : "checklist";
  const state = panelState(p, now);
  const score = complianceScore(p, now);
  const pending = p.docs.filter((d) => d.status === "pending").length;
  const label = (d: ComplianceDoc) => REQUIREMENTS[d.requirement].label;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/staff/suppliers" className="text-sm text-muted hover:underline">← All suppliers</Link>
        <div className="mt-2 flex flex-wrap items-center gap-4">
          <ScoreRing score={score} />
          <div className="min-w-0 flex-1">
            <h1 className="text-[26px] font-extrabold tracking-tight">{p.name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
              <Badge tone={state.tone}>{state.label}</Badge>
              <span>{p.tier ? `${TIER_LABEL[p.tier]} tier` : "No tier yet"}</span>
              <span className="text-muted">· {p.categories.join(", ") || "No services yet"}</span>
              {p.lastReviewedOn && <span className="text-muted">· Last reviewed {formatDate(p.lastReviewedOn)}</span>}
            </div>
          </div>
        </div>
        <p className="mt-2 text-sm text-muted">{state.detail}</p>
      </div>
      {sp.added === "1" && <Notice tone="good">Supplier added and invited. They’ll appear as signed in once they create their account with {p.contactEmail}.</Notice>}

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-4">
          <LinkTabs
            label="Supplier record"
            current={tab}
            tabs={[
              { id: "checklist", label: <>Checklist{pending > 0 && <span className="ml-1.5"><Badge tone="brand">{pending} to check</Badge></span>}</>, href: `/staff/suppliers/${id}` },
              { id: "documents", label: "All documents", href: `/staff/suppliers/${id}?tab=documents` },
              { id: "kpis", label: "KPIs", href: `/staff/suppliers/${id}?tab=kpis` },
              { id: "history", label: "Audit log and notes", href: `/staff/suppliers/${id}?tab=history` },
            ]}
          />
          {tab === "checklist" && <Checklist p={p} now={now} />}
          {tab === "documents" && (
            <Card className="overflow-hidden">
              <DocumentsTable docs={p.docs} label={label} today={now} />
            </Card>
          )}
          {tab === "kpis" && (
            <Suspense fallback={<Skeleton className="h-64" />}>
              <Kpis id={id} />
            </Suspense>
          )}
          {tab === "history" && (
            <Suspense fallback={<Skeleton className="h-64" />}>
              <History id={id} />
            </Suspense>
          )}
        </div>
        <Actions p={p} now={now} />
      </div>
    </div>
  );
}

export default function StaffSupplier(props: PageProps<"/staff/suppliers/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="h-[480px]" />}>
      <Detail {...props} />
    </Suspense>
  );
}
