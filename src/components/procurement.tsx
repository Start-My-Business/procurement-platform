// Procurement display pieces shared by the customer and supplier portals. Server components.
import type { ReactNode } from "react";
import {
  CHANGE_STATUS_LABEL,
  formatDate,
  gbp,
  isUnchanged,
  scopeDiff,
  type ChangeRequest,
  type PackageBase,
  type Party,
  type Scope,
  type Supplier,
  type Terms,
} from "@/lib/procurement/domain";
import { KPI_TARGETS, onTarget } from "@/lib/procurement/kpi";
import { Badge, Card, CardHeader, List, Stat, Table } from "./ui";

/** Typed terms in a scrollable box, or a link to the PDF. */
export function TermsDoc({ terms }: { terms: Terms }) {
  if (terms.hasFile) {
    return (
      <p className="text-sm">
        <a href={`/files/terms/${terms.id}`} target="_blank" rel="noopener" className="font-semibold underline underline-offset-2">
          Read {terms.fileName || "the PDF"} (opens in a new tab)
        </a>
      </p>
    );
  }
  return (
    <div
      tabIndex={0}
      aria-label={`${terms.kind === "terms" ? "Terms of business" : "Letter of engagement"}, version ${terms.version}`}
      className="max-h-60 overflow-auto rounded-xl bg-tile px-4 py-3 text-[13px] whitespace-pre-wrap focus-visible:outline-2 focus-visible:outline-focus"
    >
      {terms.body}
    </div>
  );
}

/** "Changes from the standard scope" (procurement.html diffBlock). */
export function DiffBlock({ base, scope, audience }: { base: PackageBase; scope: Pick<Scope, "deliverables" | "acceptance">; audience: Party }) {
  const d = scopeDiff(base, scope);
  if (isUnchanged(d)) return null;
  return (
    <Card>
      <CardHeader
        title="Changes from the standard scope"
        sub={
          audience === "supplier"
            ? `Standard package: ${base.name}. The customer changed it, so read these before quoting.`
            : `Standard package: ${base.name} at ${gbp(base.price)}.`
        }
      />
      <ul className="space-y-1 px-5 py-4 text-sm">
        {d.added.map((x) => (
          <li key={"a" + x} className="text-good"><span className="sr-only">Added: </span>+ {x}</li>
        ))}
        {d.removed.map((x) => (
          <li key={"r" + x} className="text-bad line-through"><span className="sr-only">Removed: </span>{x}</li>
        ))}
        {d.acceptanceChanged && <li>Sign-off criteria changed</li>}
      </ul>
    </Card>
  );
}

export function ScopeCard({ scope, footer }: { scope: Scope; footer?: ReactNode }) {
  return (
    <Card>
      <CardHeader title="Scope" />
      <div className="space-y-4 p-5">
        {scope.summary && <p className="text-sm">{scope.summary}</p>}
        <List title="Deliverables" items={scope.deliverables} />
        <List title="Done when" items={scope.acceptance} />
        <List title="Assumptions" items={scope.assumptions ?? []} />
        {footer}
      </div>
    </Card>
  );
}

/** Every change request on a job. Prices are in the viewer's own prices. */
export function ChangeHistory({ changes, viewer }: { changes: ChangeRequest[]; viewer: Party }) {
  if (!changes.length) return null;
  const who = (p: Party) => (p === viewer ? "You" : p === "customer" ? "Customer" : "Supplier");
  return (
    <details className="rounded-xl border border-line">
      <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold">Change history ({changes.length})</summary>
      <Table head={["Date", "Raised by", "Description", "New price", "New finish", "Status"]}>
        {changes.map((c) => (
          <tr key={c.id}>
            <td className="whitespace-nowrap">{formatDate(c.raisedAt)}</td>
            <td><Badge tone={c.raisedBy === "customer" ? "good" : "neutral"}>{who(c.raisedBy)}</Badge></td>
            <td className="max-w-80">{c.description}</td>
            <td>{c.newPrice != null ? gbp(c.newPrice) : "—"}</td>
            <td className="whitespace-nowrap">{c.newFinish ? formatDate(c.newFinish) : "—"}</td>
            <td><Badge tone={CHANGE_STATUS_LABEL[c.status].tone}>{CHANGE_STATUS_LABEL[c.status].label}</Badge></td>
          </tr>
        ))}
      </Table>
    </details>
  );
}

/** A change request waiting for the viewer's decision, with what it would change. */
export function ChangeProposal({ change, agreedPrice, agreedFinish, children }: { change: ChangeRequest; agreedPrice: number; agreedFinish: string; children: ReactNode }) {
  return (
    <div className="space-y-2 border-t border-warn/30 pt-3 first:border-0 first:pt-0">
      <p className="text-sm">{change.description}</p>
      {change.newPrice != null && (
        <p className="text-[13px]"><b>Proposed new price:</b> {gbp(change.newPrice)} <span className="text-muted">(agreed is {gbp(agreedPrice)})</span></p>
      )}
      {change.newFinish && (
        <p className="text-[13px]"><b>Proposed new finish date:</b> {formatDate(change.newFinish)} <span className="text-muted">(agreed is {formatDate(agreedFinish)})</span></p>
      )}
      {children}
    </div>
  );
}

/** Stars-style 1–5 picker as radio buttons (keyboard and screen-reader friendly). */
export function ScoreInput({ name, label }: { name: string; label: string }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-[13px] font-semibold">{label}</legend>
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className="cursor-pointer">
            <input type="radio" name={name} value={n} required className="peer sr-only" />
            <span className="grid size-9 place-items-center rounded-lg border border-line text-sm peer-checked:border-char peer-checked:bg-char peer-checked:text-bg peer-focus-visible:outline-2 peer-focus-visible:outline-focus">
              {n}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Supplier Code section 10 KPIs against their targets. Cost isn't measured until invoicing exists. */
export function KpiCards({ s }: { s: Pick<Supplier, "kpiTime" | "kpiQuality" | "kpiCost" | "csat"> }) {
  const cards: { label: string; value: number | null; target: number; show: (v: number) => string; desc: string }[] = [
    { label: "Time", value: s.kpiTime, target: KPI_TARGETS.time, show: (v) => `${Math.round(v)}%`, desc: "Quotes on time and jobs finished by the agreed date" },
    { label: "Quality", value: s.kpiQuality, target: KPI_TARGETS.quality, show: (v) => `${Math.round(v)}%`, desc: "Jobs with no work returned for supplier error" },
    { label: "Satisfaction", value: s.csat, target: KPI_TARGETS.satisfaction, show: (v) => `${v.toFixed(1)} / 5`, desc: "Average of customers’ sign-off ratings" },
    { label: "Cost", value: s.kpiCost, target: KPI_TARGETS.cost, show: (v) => `${Math.round(v)}%`, desc: "Invoices matching the agreed price" },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {cards.map((k) => {
        const ok = onTarget(k.value, k.target);
        const target = k.label === "Satisfaction" ? `${k.target.toFixed(1)} / 5` : `${k.target}%`;
        return (
          <Stat
            key={k.label}
            label={k.label}
            value={k.value == null ? "—" : k.show(k.value)}
            tone={ok == null ? undefined : ok ? "good" : "bad"}
            note={
              <>
                {k.desc}. Target {target}
                {ok == null ? (k.label === "Cost" ? ". Not measured yet." : ". No data yet.") : ok ? ". On track." : ". Below target."}
              </>
            }
          />
        );
      })}
    </div>
  );
}
