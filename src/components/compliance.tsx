// Supplier compliance building blocks, shared by the supplier portal and the staff console.
// Layout and wording follow docs/reference/supplier-compliance.html.
import type { ReactNode } from "react";
import { STATE_LABEL, STATE_TONE, expiryBadge, kpiTargets, type ComplianceDoc, type Line } from "@/lib/compliance/domain";
import { formatDate, gbp, SERVICE_GROUPS } from "@/lib/procurement/domain";
import { Badge, cx, Table } from "./ui";

const DOT: Record<string, string> = { good: "bg-good", warn: "bg-warn", bad: "bg-bad", brand: "bg-brand", neutral: "bg-line" };

export const fileHref = (d: Pick<ComplianceDoc, "id" | "hasFile">) => (d.hasFile ? `/files/compliance/${d.id}` : null);

/** What's on file for a document: file name or number, cover and expiry. */
export function DocMeta({ doc, today }: { doc: ComplianceDoc; today: string }) {
  const exp = expiryBadge(doc.expiresOn, today);
  const href = fileHref(doc);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      {doc.fileName && (href ? <a href={href} className="font-medium underline underline-offset-2">{doc.fileName}</a> : <b className="font-medium">{doc.fileName}</b>)}
      {doc.value && <span className="font-medium">{doc.value}</span>}
      {doc.cover != null && <span>Cover {gbp(doc.cover)}</span>}
      {exp && <Badge tone={exp.tone}>{exp.label}</Badge>}
    </span>
  );
}

/** One line of the compliance checklist (prototype doc-row). `children` holds the actions. */
export function DocRow({ line, today, children }: { line: Line; today: string; children?: ReactNode }) {
  const { requirement, rule, state } = line;
  const shown = line.valid ?? line.latest;
  const tone = STATE_TONE[state];
  return (
    <li className="flex flex-wrap items-start gap-3 px-5 py-4">
      <span aria-hidden className={cx("mt-1.5 size-2.5 shrink-0 rounded-full", DOT[tone])} />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{requirement.label}</span>
          {rule.required ? <span className="text-xs font-semibold text-bad">Required</span> : <span className="text-xs text-muted">Optional</span>}
          <Badge tone={tone}>{STATE_LABEL[state]}</Badge>
          {line.renewalPending && <Badge tone="brand">Renewal pending review</Badge>}
        </div>
        <div className="text-[13px] text-muted">
          {requirement.hint}
          {rule.minCover != null && ` Cover must be at least ${gbp(rule.minCover)}.`}
        </div>
        {shown && (
          <div className="text-[13px]">
            <DocMeta doc={shown} today={today} />
            <span className="text-muted"> · submitted {formatDate(shown.uploadedAt)}</span>
          </div>
        )}
        {state === "rejected" && line.latest?.rejectReason && (
          <p className="text-[13px] text-bad">Rejected: {line.latest.rejectReason}. Please upload it again.</p>
        )}
        {state === "low_cover" && <p className="text-[13px] text-bad">The cover on file is below the {gbp(rule.minCover)} minimum.</p>}
      </div>
      {children && <div className="w-full sm:w-auto sm:max-w-sm">{children}</div>}
    </li>
  );
}

/** A titled group of checklist lines. */
export function DocSection({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-2xl border border-line bg-bg">
      <div className="border-b border-line px-5 py-3.5">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        <p className="text-[13px] text-muted">{sub}</p>
      </div>
      <ul className="divide-y divide-line">{children}</ul>
    </section>
  );
}

/** Every upload for a supplier (prototype "Documents" tab). */
export function DocumentsTable({ docs, label, today }: { docs: ComplianceDoc[]; label: (d: ComplianceDoc) => string; today: string }) {
  const sorted = [...docs].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  if (!sorted.length) return <p className="px-5 py-4 text-sm text-muted">Nothing uploaded yet.</p>;
  return (
    <Table head={["Document", "File / number", "Submitted", "Expiry", "Status"]}>
      {sorted.map((d) => {
        const exp = expiryBadge(d.expiresOn, today);
        const href = fileHref(d);
        return (
          <tr key={d.id}>
            <td>{label(d)}</td>
            <td>{href ? <a href={href} className="underline underline-offset-2">{d.fileName}</a> : (d.value ?? d.fileName)}</td>
            <td className="text-muted">{formatDate(d.uploadedAt)}</td>
            <td>{exp ? <Badge tone={exp.tone}>{exp.label}</Badge> : "—"}</td>
            <td>
              <Badge tone={d.status === "verified" ? "good" : d.status === "pending" ? "brand" : "bad"}>
                {d.status === "verified" ? "Verified" : d.status === "pending" ? "Pending review" : "Rejected"}
              </Badge>
              {d.rejectReason && <div className="mt-1 text-[12.5px] text-muted">{d.rejectReason}</div>}
            </td>
          </tr>
        );
      })}
    </Table>
  );
}

/** KPI targets against actuals (Supplier Code 10.7; prototype "KPI Targets vs Actuals"). */
export function KpiTargets({ k }: { k: Parameters<typeof kpiTargets>[0] }) {
  return (
    <ul className="divide-y divide-line">
      {kpiTargets(k).map((x) => (
        <li key={x.key} className="flex flex-wrap items-center gap-3 px-5 py-3">
          <span aria-hidden className={cx("size-2.5 shrink-0 rounded-full", x.pass == null ? "bg-line" : x.pass ? "bg-good" : "bg-bad")} />
          <div className="min-w-0 flex-1">
            <div className="font-semibold">{x.label}</div>
            <div className="text-[13px] text-muted">
              Target: {x.target}
              {x.pass === false && <> · If below: {x.action}</>}
            </div>
          </div>
          {x.actual ? <Badge tone={x.pass ? "good" : "bad"}>{x.actual}{x.pass ? "" : " (below target)"}</Badge> : <span className="text-sm text-muted">{x.key === "cost" ? "Not measured yet" : "No data yet"}</span>}
        </li>
      ))}
    </ul>
  );
}

/** Service checkboxes, grouped as on the request form. Posts "categories". */
export function ServiceCheckboxes({ selected = [], legend }: { selected?: string[]; legend: string }) {
  return (
    <fieldset className="space-y-3">
      <legend className="sr-only">{legend}</legend>
      {SERVICE_GROUPS.map((g) => (
        <div key={g.name}>
          <div className="mb-1 text-[13px] font-semibold">{g.name}</div>
          <div className="flex flex-wrap gap-1.5">
            {g.items.map((c) => (
              <label key={c} className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line px-3 py-1.5 text-[13px] has-[:checked]:border-char has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus">
                <input type="checkbox" name="categories" value={c} defaultChecked={selected.includes(c)} className="size-4 accent-[var(--char)]" />
                {c}
              </label>
            ))}
          </div>
        </div>
      ))}
    </fieldset>
  );
}
