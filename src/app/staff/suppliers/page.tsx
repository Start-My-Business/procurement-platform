import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ServiceCheckboxes } from "@/components/compliance";
import { Badge, Button, Card, CardHeader, Field, Input, Notice, PageHeader, ScoreRing, Select, Skeleton, StatLink, Table } from "@/components/ui";
import { expiryBadge, matchesFilter, PANEL_FILTERS, panelRow, panelState, type PanelFilter } from "@/lib/compliance/domain";
import { getStaffComplianceRepo } from "@/lib/compliance/repo";
import { TIER_LABEL, TIERS, type Tier } from "@/lib/compliance/requirements";
import { formatDate, today } from "@/lib/procurement/domain";
import { requireStaff } from "@/lib/session";
import { MonitorTabs } from "../_components/monitor-tabs";
import { addSupplierAction, sendRemindersAction } from "./actions";

export const metadata: Metadata = { title: "Suppliers" };

type Search = Awaited<PageProps<"/staff/suppliers">["searchParams"]>;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

/** Builds a link that keeps the other filters. */
function hrefWith(sp: Search, change: Record<string, string | null>) {
  const q = new URLSearchParams();
  for (const k of ["q", "tier", "status", "filter"]) {
    const v = k in change ? change[k] : str(sp[k]);
    if (v) q.set(k, v);
  }
  const s = q.toString();
  return s ? `/staff/suppliers?${s}` : "/staff/suppliers";
}

async function Panel({ searchParams }: { searchParams: PageProps<"/staff/suppliers">["searchParams"] }) {
  const [sp, repo] = await Promise.all([searchParams, requireStaff().then(getStaffComplianceRepo)]);
  const profiles = await repo.listProfiles();
  const now = today();
  const rows = profiles.map((p) => ({ p, r: panelRow(p, now), state: panelState(p, now) }));

  const filter = (PANEL_FILTERS as string[]).includes(str(sp.filter)) ? (str(sp.filter) as PanelFilter) : null;
  const q = str(sp.q).trim().toLowerCase();
  const tier = (TIERS as string[]).includes(str(sp.tier)) ? (str(sp.tier) as Tier) : null;
  const status = str(sp.status);

  const approved = rows.filter((x) => x.p.approved);
  const count = (f: PanelFilter, among = rows) => among.filter((x) => matchesFilter(x.r, f)).length;
  const compliantPct = approved.length ? Math.round((count("compliant", approved) / approved.length) * 100) : 100;
  const lapsed = approved.filter((x) => x.r.daysToExpiry != null && x.r.daysToExpiry < 0);

  const shown = rows
    .filter((x) => !filter || matchesFilter(x.r, filter))
    .filter((x) => !q || x.p.name.toLowerCase().includes(q) || x.p.categories.some((c) => c.toLowerCase().includes(q)))
    .filter((x) => !tier || x.p.tier === tier)
    .filter((x) => !status || (status === "applicant" ? !x.p.approved : status === "suspended" ? Boolean(x.p.suspendedAt) : status === "matchable" ? x.state.tone === "good" : x.p.approved && x.state.tone !== "good"))
    .sort((a, b) => Number(a.p.approved) - Number(b.p.approved) || a.r.score - b.r.score || a.p.name.localeCompare(b.p.name));

  const tile = (f: PanelFilter) => ({ href: filter === f ? hrefWith(sp, { filter: null }) : hrefWith(sp, { filter: f }), active: filter === f });

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <StatLink label="Panel compliant" value={`${compliantPct}%`} tone={compliantPct >= 90 ? "good" : "warn"} {...tile("compliant")} />
        <StatLink label="Non-compliant" value={count("noncompliant")} tone={count("noncompliant") ? "bad" : undefined} {...tile("noncompliant")} />
        <StatLink label="Documents to check" value={rows.reduce((a, x) => a + x.r.pending, 0)} tone={count("pending") ? "warn" : undefined} {...tile("pending")} />
        <StatLink label="Expiring within 30 days" value={count("exp30")} tone={count("exp30") ? "bad" : undefined} {...tile("exp30")} />
        <StatLink label="Expiring within 60 days" value={count("exp60")} tone={count("exp60") ? "warn" : undefined} {...tile("exp60")} />
        <StatLink label="Suppliers" value={rows.length} href={hrefWith(sp, { filter: null, q: null, tier: null, status: null })} active={false} />
      </div>

      {lapsed.length > 0 && (
        <Notice tone="bad">
          <b>{lapsed.length} approved supplier{lapsed.length === 1 ? " has" : "s have"} an expired document</b> and can’t receive new requests:{" "}
          {lapsed.map((x, i) => (
            <span key={x.p.supplierId}>
              {i > 0 && ", "}
              <Link href={`/staff/suppliers/${x.p.supplierId}`} className="underline underline-offset-2">{x.p.name}</Link>
            </span>
          ))}
          .
        </Notice>
      )}

      <form className="flex flex-wrap items-end gap-3" role="search" aria-label="Filter suppliers">
        {filter && <input type="hidden" name="filter" value={filter} />}
        <Field label="Search" htmlFor="q">
          <Input id="q" name="q" type="search" defaultValue={str(sp.q)} placeholder="Name or service" className="w-56" />
        </Field>
        <Field label="Tier" htmlFor="tier">
          <Select id="tier" name="tier" defaultValue={tier ?? ""}>
            <option value="">All tiers</option>
            {TIERS.map((t) => <option key={t} value={t}>{TIER_LABEL[t]}</option>)}
          </Select>
        </Field>
        <Field label="Status" htmlFor="status">
          <Select id="status" name="status" defaultValue={status}>
            <option value="">All</option>
            <option value="matchable">In the matching pool</option>
            <option value="attention">Approved, needs attention</option>
            <option value="suspended">Suspended</option>
            <option value="applicant">Applicants</option>
          </Select>
        </Field>
        <Button type="submit" variant="secondary">Filter</Button>
        {(q || tier || status || filter) && <Link href="/staff/suppliers" className="pb-2 text-sm underline underline-offset-2">Clear</Link>}
      </form>

      <Card className="overflow-hidden">
        <Table head={["Supplier", "Score", "Tier", "Status", "Next expiry", "To check", "Last reviewed"]}>
          {shown.map(({ p, r, state }) => {
            const exp = expiryBadge(r.nextExpiry, now);
            return (
              <tr key={p.supplierId}>
                <td>
                  <Link href={`/staff/suppliers/${p.supplierId}`} className="font-medium hover:underline">{p.name}</Link>
                  <div className="text-[12.5px] text-muted">{p.categories.join(", ") || "No services yet"}</div>
                </td>
                <td><ScoreRing score={r.score} size="sm" /></td>
                <td>{p.tier ? TIER_LABEL[p.tier] : <span className="text-muted">Not set</span>}</td>
                <td><Badge tone={state.tone}>{state.label}</Badge></td>
                <td>{exp ? <Badge tone={exp.tone}>{exp.label}</Badge> : <span className="text-muted">—</span>}</td>
                <td>{r.pending ? <Badge tone="brand">{r.pending}</Badge> : <span className="text-muted">0</span>}</td>
                <td className="text-muted">{p.lastReviewedOn ? formatDate(p.lastReviewedOn) : "Never"}</td>
              </tr>
            );
          })}
        </Table>
        {!shown.length && <p className="px-5 py-4 text-sm text-muted">No suppliers match these filters.</p>}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Add a supplier" sub="We email them an invitation. When they sign up with that address, they join this entry." />
          <ActionForm action={addSupplierAction} className="space-y-4 p-5">
                <Field label="Business name" htmlFor="add-name">
                  <Input id="add-name" name="name" required maxLength={120} autoComplete="off" />
                </Field>
                <Field label="Contact email" htmlFor="add-email">
                  <Input id="add-email" name="email" type="email" required maxLength={200} autoComplete="off" />
                </Field>
                <ServiceCheckboxes legend="Services they offer" />
                <SubmitButton pendingLabel="Adding…">Add and send invitation</SubmitButton>
              </ActionForm>
        </Card>
        <Card>
          <CardHeader title="Expiry reminders" sub="Sent automatically each day: 60, 30 and 14 days before a document expires, and on the day it expires." />
          <ActionForm action={sendRemindersAction} className="space-y-3 p-5">
            <p className="text-sm text-muted">Each reminder goes once. Nothing is sent for a document whose renewal has already been uploaded.</p>
            <SubmitButton variant="secondary" pendingLabel="Sending…">Send due reminders now</SubmitButton>
          </ActionForm>
        </Card>
      </div>
    </div>
  );
}

export default function StaffSuppliers(props: PageProps<"/staff/suppliers">) {
  return (
    <>
      <PageHeader title="Supplier compliance" sub="Documents, tiers and who can receive requests for quotes." />
      <MonitorTabs current="suppliers" />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Panel searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
