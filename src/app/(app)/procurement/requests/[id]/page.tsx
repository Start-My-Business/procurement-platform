import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Badge, Button, Card, CardHeader, Notice, Skeleton, Table } from "@/components/ui";
import { CRITERIA, formatDate, gbp, normaliseWeights, scoreQuotes, stage, timeStatus } from "@/lib/procurement/domain";
import { getRepo } from "@/lib/procurement/repo";
import { requireCustomer } from "@/lib/session";
import { awardAction, cancelAction } from "../../actions";
import { CompleteForm, MilestoneList, RecordQuoteForm } from "./forms";

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h3 className="mb-1 text-[13px] font-semibold">{title}</h3>
      <ul className="list-disc space-y-0.5 pl-5 text-sm">{items.map((x) => <li key={x}>{x}</li>)}</ul>
    </div>
  );
}

async function RequestDetail({ params, searchParams }: PageProps<"/procurement/requests/[id]">) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const repo = await getRepo(await requireCustomer());
  const [r, suppliers] = await Promise.all([repo.getRequest(id), repo.listSuppliers()]);
  if (!r) notFound();

  const st = stage(r);
  const ts = timeStatus(r);
  const name = (sid: string | null) => suppliers.find((s) => s.id === sid)?.name ?? "Unknown supplier";
  const scored = scoreQuotes(r, suppliers);
  const w = normaliseWeights(r.weights);
  const sent = typeof sp.sent === "string" ? Number(sp.sent) : 0;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/procurement/requests" className="text-sm text-muted hover:underline">← All requests</Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-[26px] font-extrabold tracking-tight">{r.title}</h1>
          <Badge tone={st.tone}>{st.label}</Badge>
          {ts.label !== "—" && <Badge tone={ts.tone}>{ts.label}</Badge>}
        </div>
        <p className="mt-1 text-muted">
          {r.category} · Budget {gbp(r.budget)} · Needed by {formatDate(r.neededBy)}
        </p>
      </div>

      {sent > 0 && r.status === "quotes" && <Notice tone="good">Sent to {sent} supplier{sent > 1 ? "s" : ""}. Quotes are due by {formatDate(r.quoteDeadline)}.</Notice>}

      {r.status === "quotes" && (
        <Card>
          <CardHeader
            title="Quotes"
            sub={`Due ${formatDate(r.quoteDeadline)} · scored on ${CRITERIA.map(([k, l]) => `${l} ${Math.round(w[k])}%`).join(", ")}`}
          />
          {scored.length ? (
            <Table head={["", "Supplier", "Price", "Dates", ...CRITERIA.map(([, l]) => l), "Score", ""]}>
              {scored.map((q, i) => (
                <tr key={q.supplierId} className={i === 0 ? "bg-good-soft/40" : ""}>
                  <td className="font-semibold">{i === 0 ? <Badge tone="good">Best</Badge> : `#${i + 1}`}</td>
                  <td>
                    <div className="font-medium">{q.supplierName}</div>
                    {q.notes && <div className="max-w-56 text-[12.5px] text-muted">{q.notes}</div>}
                  </td>
                  <td className="font-semibold">{gbp(q.price)}</td>
                  <td className="text-[13px] whitespace-nowrap">{formatDate(q.startDate)} → {formatDate(q.finishDate)}</td>
                  {CRITERIA.map(([k]) => <td key={k} className="text-muted">{q.scores[k]}</td>)}
                  <td className="text-lg font-extrabold">{q.total}</td>
                  <td>
                    <form action={awardAction}>
                      <input type="hidden" name="requestId" value={r.id} />
                      <input type="hidden" name="supplierId" value={q.supplierId} />
                      <Button size="sm" variant={i === 0 ? "primary" : "secondary"}>Award</Button>
                    </form>
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <p className="px-5 py-4 text-sm text-muted">No quotes yet. Suppliers have until {formatDate(r.quoteDeadline)}.</p>
          )}
          <div className="border-t border-line p-5">
            <h3 className="mb-3 text-[13px] font-semibold">Record a quote that came in by email</h3>
            <RecordQuoteForm requestId={r.id} suppliers={r.invites.map((i) => ({ id: i.supplierId, name: name(i.supplierId) }))} />
          </div>
        </Card>
      )}

      {(r.status === "underway" || r.status === "completed") && (
        <Card>
          <CardHeader title="Delivery" sub={`${name(r.awardedTo)} · ${gbp(r.awardedPrice)} · ${formatDate(r.startDate)} → ${formatDate(r.finishDate)}`} />
          <div className="grid gap-6 p-5 lg:grid-cols-2">
            <div>
              <h3 className="mb-2 text-[13px] font-semibold">Milestones</h3>
              <MilestoneList requestId={r.id} milestones={r.milestones} locked={r.status === "completed"} />
            </div>
            <div>
              {r.status === "underway" ? (
                <>
                  <h3 className="mb-2 text-[13px] font-semibold">Finished? Rate the work</h3>
                  <CompleteForm requestId={r.id} />
                </>
              ) : (
                r.rating && (
                  <dl className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl bg-tile p-3"><dt className="text-[12.5px] text-muted">Quality</dt><dd className="text-xl font-extrabold">{r.rating.quality}/5</dd></div>
                    <div className="rounded-xl bg-tile p-3"><dt className="text-[12.5px] text-muted">Satisfaction</dt><dd className="text-xl font-extrabold">{r.rating.satisfaction}/5</dd></div>
                    <div className="rounded-xl bg-tile p-3"><dt className="text-[12.5px] text-muted">On time</dt><dd className="text-xl font-extrabold">{r.rating.onTime ? "Yes" : "No"}</dd></div>
                    {r.rating.comment && <p className="col-span-3 text-sm text-muted">“{r.rating.comment}”</p>}
                  </dl>
                )
              )}
            </div>
          </div>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card>
          <CardHeader title="Scope" />
          <div className="space-y-4 p-5">
            <p className="text-sm">{r.scope.summary}</p>
            <List title="Deliverables" items={r.scope.deliverables} />
            <List title="How you’ll know it’s done" items={r.scope.acceptance} />
            <List title="Assumptions" items={r.scope.assumptions} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Invited suppliers" />
          <ul className="divide-y divide-line">
            {r.invites.map((i) => (
              <li key={i.supplierId} className="px-5 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">{name(i.supplierId)}</span>
                  <Badge tone={i.status === "Awarded" ? "good" : i.status === "Quoted" ? "warn" : "neutral"}>{i.status}</Badge>
                </div>
                {i.reason && <p className="text-[12.5px] text-muted">{i.reason}</p>}
              </li>
            ))}
          </ul>
          {r.status === "quotes" && (
            <form action={cancelAction} className="border-t border-line p-4">
              <input type="hidden" name="requestId" value={r.id} />
              <Button variant="ghost" size="sm">Cancel this request</Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}

export default function RequestPage(props: PageProps<"/procurement/requests/[id]">) {
  return (
    <Suspense fallback={<div className="space-y-6"><Skeleton className="h-20" /><Skeleton className="h-72" /></div>}>
      <RequestDetail {...props} />
    </Suspense>
  );
}
