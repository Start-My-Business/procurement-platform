import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { InlineEdit } from "@/components/inline-edit";
import { Badge, Button, ButtonLink, Card, CardHeader, Field, Input, Notice, PageHeader, Select, Skeleton, Textarea } from "@/components/ui";
import { formatDateTime } from "@/lib/platform/domain";
import { CATEGORIES } from "@/lib/procurement/domain";
import { requireStaff } from "@/lib/session";
import {
  CURRENCIES,
  DEFAULT_SERVICE_MARKUP,
  filterServices,
  money,
  parseQuery,
  rowLabel,
  SORT_LABEL,
  sortServices,
  SOURCE_LABEL,
  SOURCES,
  type ServiceQuery,
  type SortKey,
  type SupplierServiceRow,
} from "@/lib/supplier-db/domain";
import { getSupplierDbRepo } from "@/lib/supplier-db/repo";
import { addServiceAction, updateCellAction } from "./actions";

export const metadata: Metadata = { title: "Supplier database" };

/** Rows shown at once; filters narrow the rest. */
const SHOWN = 300;
const BASE = "/staff/supplier-database";

const TYPE_OPTIONS = [{ value: "", label: "Not matched" }, ...CATEGORIES.map((c) => ({ value: c, label: c }))];
const currencyOptions = (current: string) => [...new Set([current, ...CURRENCIES])].map((c) => ({ value: c, label: c }));

function hrefWith(q: ServiceQuery, change: Partial<Record<keyof ServiceQuery, string | null>>) {
  const p = new URLSearchParams();
  const merged = { q: q.q, source: q.source, type: q.type, sort: q.sort, dir: q.dir, ...change };
  if (merged.q) p.set("q", merged.q);
  if (merged.source) p.set("source", merged.source);
  if (merged.type) p.set("type", merged.type);
  if (merged.sort && merged.sort !== "updated") p.set("sort", merged.sort);
  if (merged.dir && !(merged.sort === "updated" && merged.dir === "desc") && !(merged.sort !== "updated" && merged.dir === "asc")) p.set("dir", merged.dir);
  const s = p.toString();
  return s ? `${BASE}?${s}` : BASE;
}

function SortHeader({ q, sort, children, className }: { q: ServiceQuery; sort?: SortKey; children: string; className?: string }) {
  const base = "border-b border-line bg-tile px-3 py-2.5 text-left text-[13px] font-medium whitespace-nowrap text-muted";
  if (!sort) return <th scope="col" className={`${base} ${className ?? ""}`}>{children}</th>;
  const active = q.sort === sort;
  const next = active ? (q.dir === "asc" ? "desc" : "asc") : sort === "updated" ? "desc" : "asc";
  return (
    <th scope="col" aria-sort={active ? (q.dir === "asc" ? "ascending" : "descending") : "none"} className={`${base} ${className ?? ""}`}>
      <Link href={hrefWith(q, { sort, dir: next })} className="inline-flex items-center gap-1 rounded hover:text-ink hover:underline">
        {children}
        <span aria-hidden className="text-[11px]">{active ? (q.dir === "asc" ? "▲" : "▼") : "↕"}</span>
        <span className="sr-only">{active ? `, sorted ${q.dir === "asc" ? "low to high" : "high to low"}. Select to reverse.` : `. Select to sort by ${SORT_LABEL[sort].toLowerCase()}.`}</span>
      </Link>
    </th>
  );
}

const muted = (t: string) => <span className="text-muted">{t}</span>;

function Row({ r }: { r: SupplierServiceRow }) {
  const label = rowLabel(r);
  const cell = { id: r.id, action: updateCellAction };
  const by = r.updatedVia === "staff" ? (r.updatedBy ?? "staff") : r.updatedVia === "supplier" ? "the supplier" : r.updatedVia === "import" ? "file import" : r.updatedVia === "email" ? "email" : "automatically";
  const longDescription = (r.description?.length ?? 0) > 60;
  return (
    <tr className="align-top">
      <td className="whitespace-nowrap">
        <span className="block">{formatDateTime(r.updatedAt)}</span>
        <span className="block text-[12px] text-muted">{by}</span>
      </td>
      <td className="min-w-56">
        <InlineEdit {...cell} field="supplierName" label={`Supplier name for ${label} (changes every service of theirs)`} value={r.supplierName}>
          <b>{r.supplierName}</b>
        </InlineEdit>
        <InlineEdit {...cell} field="serviceName" label={`Service name for ${label}`} value={r.serviceName}>
          {r.serviceName}
        </InlineEdit>
        {!r.approved && (
          <Link href={`/staff/suppliers/${r.supplierId}`} className="mt-1 inline-block hover:opacity-80">
            <Badge tone="warn">Not approved yet</Badge>
          </Link>
        )}
      </td>
      <td>
        <InlineEdit {...cell} field="email" label={`Email for ${r.supplierName} (all their services)`} value={r.email ?? ""} inputMode="email">
          {r.email ? <span className="block max-w-52 truncate" title={r.email}>{r.email}</span> : muted("Not set")}
        </InlineEdit>
      </td>
      <td className="whitespace-nowrap">
        <InlineEdit {...cell} field="phone" label={`Phone for ${r.supplierName} (all their services)`} value={r.phone ?? ""} inputMode="tel">
          {r.phone ?? muted("Not set")}
        </InlineEdit>
      </td>
      <td className="min-w-48 max-w-64">
        <InlineEdit {...cell} field="description" label={`Description for ${label}`} value={r.description ?? ""} kind="textarea" preview={longDescription ? r.description : null}>
          {r.description ? <span className="line-clamp-2">{r.description}</span> : muted("None")}
        </InlineEdit>
      </td>
      <td className="text-right whitespace-nowrap">
        <InlineEdit {...cell} field="price" label={`Price for ${label}, in ${r.currency}`} value={r.price == null ? "" : String(r.price)} inputMode="decimal">
          {r.price == null ? muted("Not set") : money(r.price, r.currency)}
        </InlineEdit>
      </td>
      <td>
        <InlineEdit {...cell} field="currency" label={`Currency for ${label}`} value={r.currency} kind="select" options={currencyOptions(r.currency)}>
          {r.currency}
        </InlineEdit>
      </td>
      <td className="min-w-28">
        <InlineEdit {...cell} field="timeline" label={`Timeline for ${label}`} value={r.timeline ?? ""}>
          {r.timeline ?? muted("Not set")}
        </InlineEdit>
      </td>
      <td className="text-right whitespace-nowrap">
        <InlineEdit {...cell} field="markupPct" label={`Markup for ${label}, as a percentage`} value={String(r.markupPct)} inputMode="decimal">
          {`${r.markupPct}%`}
        </InlineEdit>
      </td>
      <td className="text-right font-semibold whitespace-nowrap">{r.customerPrice == null ? muted("—") : money(r.customerPrice, r.currency)}</td>
      <td className="min-w-40">
        <InlineEdit {...cell} field="serviceType" label={`Service type for ${label}`} value={r.serviceType ?? ""} kind="select" options={TYPE_OPTIONS}>
          {r.serviceType ?? <Badge tone="warn">Not matched</Badge>}
        </InlineEdit>
      </td>
      <td className="min-w-32">
        <Badge tone={r.source === "self_registered" ? "brand" : "neutral"}>{SOURCE_LABEL[r.source]}</Badge>
        {r.sourceRef && r.source !== "self_registered" && <span className="mt-1 block text-[12px] break-all text-muted">{r.sourceRef}</span>}
      </td>
      <td className="whitespace-nowrap">
        <Link href={`${BASE}/${r.id}`} className="text-sm underline underline-offset-2" aria-label={`History of ${label}`}>
          History
        </Link>
      </td>
    </tr>
  );
}

async function Rows({ searchParams }: { searchParams: PageProps<"/staff/supplier-database">["searchParams"] }) {
  const [sp, repo] = await Promise.all([searchParams, requireStaff().then(getSupplierDbRepo)]);
  const q = parseQuery(sp);
  const rows = await repo.list();
  const matched = sortServices(filterServices(rows, q), q.sort, q.dir);
  const shown = matched.slice(0, SHOWN);
  const unmatched = rows.filter((r) => !r.serviceType).length;
  const filtered = Boolean(q.q || q.source || q.type);

  return (
    <div className="space-y-4">
      <form className="flex flex-wrap items-end gap-3" role="search" aria-label="Filter the supplier table">
        {q.sort !== "updated" && <input type="hidden" name="sort" value={q.sort} />}
        <Field label="Search" htmlFor="q">
          <Input id="q" name="q" type="search" defaultValue={q.q} placeholder="Supplier, service, email…" className="w-64" />
        </Field>
        <Field label="Source" htmlFor="source">
          <Select id="source" name="source" defaultValue={q.source ?? ""}>
            <option value="">All sources</option>
            {SOURCES.map((s) => <option key={s} value={s}>{SOURCE_LABEL[s]}</option>)}
          </Select>
        </Field>
        <Field label="Service type" htmlFor="type">
          <Select id="type" name="type" defaultValue={q.type ?? ""}>
            <option value="">All service types</option>
            <option value="none">Not matched yet</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
        <Button type="submit" variant="secondary">Filter</Button>
        {filtered && <Link href={hrefWith(q, { q: null, source: null, type: null })} className="pb-2 text-sm underline underline-offset-2">Clear filters</Link>}
      </form>

      <p className="text-sm text-muted" aria-live="polite">
        {matched.length === rows.length ? `${rows.length} service${rows.length === 1 ? "" : "s"}` : `${matched.length} of ${rows.length} services match`}
        {unmatched > 0 && !q.type && (
          <>
            {" · "}
            <Link href={hrefWith(q, { type: "none" })} className="underline underline-offset-2">{unmatched} with no service type</Link>
          </>
        )}
        {matched.length > SHOWN && ` · showing the first ${SHOWN}: narrow the filters to see the rest`}
      </p>

      <Card className="overflow-hidden">
        {/* relative: keeps the screen-reader-only labels inside the scrolling area. */}
        <div className="relative overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">Supplier services. Select a cell to edit it; Enter saves and Escape cancels.</caption>
            <thead>
              <tr>
                <SortHeader q={q} sort="updated">Last updated</SortHeader>
                <SortHeader q={q} sort="supplier">Supplier: service</SortHeader>
                <SortHeader q={q}>Email</SortHeader>
                <SortHeader q={q}>Phone</SortHeader>
                <SortHeader q={q}>Description</SortHeader>
                <SortHeader q={q} sort="price" className="text-right">Price</SortHeader>
                <SortHeader q={q}>Currency</SortHeader>
                <SortHeader q={q}>Timeline</SortHeader>
                <SortHeader q={q} sort="markup" className="text-right">Markup</SortHeader>
                <SortHeader q={q} sort="customer" className="text-right">Customer price</SortHeader>
                <SortHeader q={q} sort="type">Service type</SortHeader>
                <SortHeader q={q} sort="source">Source</SortHeader>
                <SortHeader q={q}>Changes</SortHeader>
              </tr>
            </thead>
            <tbody className="[&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-2.5 [&_tr:last-child_td]:border-0">
              {shown.map((r) => <Row key={r.id} r={r} />)}
            </tbody>
          </table>
        </div>
        {!shown.length && <p className="px-5 py-4 text-sm text-muted">{rows.length ? "No services match these filters." : "No supplier services yet. Add one below."}</p>}
      </Card>
    </div>
  );
}

async function AddService() {
  const repo = await getSupplierDbRepo(await requireStaff());
  const suppliers = await repo.suppliers();
  return (
    <Card>
      <CardHeader title="Add a service" sub="For one supplier service at a time. A new supplier is listed straight away, but gets no work until you approve them on the Suppliers page." />
      <ActionForm action={addServiceAction} className="space-y-4 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Supplier" htmlFor="add-supplier">
            <Select id="add-supplier" name="supplierId" defaultValue="">
              <option value="">A new supplier (type the name)</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="New supplier’s name" htmlFor="add-new" hint="Only if they’re not in the list.">
            <Input id="add-new" name="newSupplier" maxLength={120} autoComplete="off" />
          </Field>
          <Field label="Email (optional)" htmlFor="add-email" hint="Replaces the supplier’s contact email if you give one.">
            <Input id="add-email" name="email" type="email" maxLength={200} autoComplete="off" />
          </Field>
          <Field label="Phone (optional)" htmlFor="add-phone">
            <Input id="add-phone" name="phone" type="tel" maxLength={40} autoComplete="off" />
          </Field>
          <Field label="Service" htmlFor="add-service" hint="As the supplier names it, for example “SEO audit and monthly SEO”.">
            <Input id="add-service" name="serviceName" required maxLength={200} autoComplete="off" />
          </Field>
          <Field label="Service type" htmlFor="add-type">
            <Select id="add-type" name="serviceType" defaultValue="detect">
              <option value="detect">Work it out from the service name</option>
              <option value="">Not matched</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Description (optional)" htmlFor="add-description">
          <Textarea id="add-description" name="description" maxLength={4000} rows={3} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Price (optional)" htmlFor="add-price" hint="The supplier’s own price.">
            <Input id="add-price" name="price" inputMode="decimal" maxLength={20} autoComplete="off" />
          </Field>
          <Field label="Currency" htmlFor="add-currency">
            <Select id="add-currency" name="currency" defaultValue="GBP">
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label="Timeline (optional)" htmlFor="add-timeline" hint="For example “10 working days”.">
            <Input id="add-timeline" name="timeline" maxLength={120} autoComplete="off" />
          </Field>
          <Field label="Markup (%)" htmlFor="add-markup">
            <Input id="add-markup" name="markupPct" inputMode="decimal" required defaultValue={String(DEFAULT_SERVICE_MARKUP)} maxLength={6} />
          </Field>
        </div>
        <SubmitButton pendingLabel="Adding…">Add service</SubmitButton>
      </ActionForm>
    </Card>
  );
}

async function Removed({ searchParams }: { searchParams: PageProps<"/staff/supplier-database">["searchParams"] }) {
  const sp = await searchParams;
  return sp.removed ? <div role="status"><Notice tone="good">Service removed. Its history is kept.</Notice></div> : null;
}

export default function SupplierDatabasePage(props: PageProps<"/staff/supplier-database">) {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Supplier database"
        sub="One row per supplier service. Select any cell to change it: each change is saved straight away, with the time and who made it, and kept in the row’s history."
        action={<ButtonLink href="/staff/supplier-database/import">Import a file</ButtonLink>}
      />
      <Notice tone="neutral">
        Staff only. Customers never see this table, a supplier’s name or contact details, their own price or the markup. From stage U4 they’ll be quoted the customer price
        only. Prices stay in the supplier’s currency.
      </Notice>
      <Suspense fallback={null}>
        <Removed searchParams={props.searchParams} />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Rows searchParams={props.searchParams} />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-64" />}>
        <AddService />
      </Suspense>
    </div>
  );
}
