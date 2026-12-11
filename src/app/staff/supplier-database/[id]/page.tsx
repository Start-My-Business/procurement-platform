import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, CardHeader, CheckboxPanel, EmptyState, Skeleton } from "@/components/ui";
import { formatDateTime } from "@/lib/platform/domain";
import { requireStaff } from "@/lib/session";
import { currencyAt, describeChange, describeVia, money, rowLabel, sourceText } from "@/lib/supplier-db/domain";
import { getSupplierDbRepo } from "@/lib/supplier-db/repo";
import { removeServiceAction } from "../actions";

export const metadata: Metadata = { title: "Supplier service history" };

async function Detail({ params }: { params: PageProps<"/staff/supplier-database/[id]">["params"] }) {
  const [{ id }, repo] = await Promise.all([params, requireStaff().then(getSupplierDbRepo)]);
  const [row, history] = await Promise.all([repo.get(id), repo.history(id)]);
  if (!row && !history.length) {
    return <EmptyState title="Service not found" body="It may have been removed before it had any history." action={<Link href="/staff/supplier-database" className="underline underline-offset-2">Back to the supplier database</Link>} />;
  }
  const title = row ? rowLabel(row) : (history.find((h) => h.serviceId && h.label)?.label ?? "Removed service");
  // Each line's prices in the currency the row had then.
  const currency = currencyAt(history, row?.currency ?? "GBP");

  return (
    <div className="space-y-6">
      <div>
        <Link href="/staff/supplier-database" className="text-sm text-muted hover:underline">← Supplier database</Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">{title}</h1>
        {row ? (
          <p className="mt-1 text-sm text-muted">
            {sourceText(row)}
            {row.sourceImport && (
              <>
                {" ("}
                <a href={`/staff/supplier-database/imports/${row.sourceImport}/file`} className="underline underline-offset-2 hover:text-ink">download the file</a>
                {")"}
              </>
            )}
            {" · "}last updated {formatDateTime(row.updatedAt)}
            {!row.approved && (
              <>
                {" · "}
                <Link href={`/staff/suppliers/${row.supplierId}`} className="hover:opacity-80"><Badge tone="warn">Not approved yet</Badge></Link>
              </>
            )}
          </p>
        ) : (
          <p className="mt-1"><Badge tone="bad">Removed</Badge></p>
        )}
      </div>

      {row && (
        <Card>
          <CardHeader title="Now" sub="Edit these in the table." />
          <dl className="grid gap-x-6 gap-y-3 p-5 text-sm sm:grid-cols-3">
            {[
              ["Price", row.price == null ? "Not set" : money(row.price, row.currency)],
              ["Markup", `${row.markupPct}%`],
              ["Customer price", row.customerPrice == null ? "—" : money(row.customerPrice, row.currency)],
              ["Service type", row.serviceType ?? "Not matched"],
              ["Timeline", row.timeline ?? "Not set"],
              ["Contact", [row.email, row.phone].filter(Boolean).join(" · ") || "Not set"],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-[13px] text-muted">{k}</dt>
                <dd className="font-medium break-words">{v}</dd>
              </div>
            ))}
          </dl>
          {row.packageId && (
            <p className="border-t border-line px-5 py-3 text-[13px] text-muted">
              This row comes from one of the supplier’s standard packages. When they change the package, the row changes too. Your edits here stay on the row and don’t change the package.
            </p>
          )}
        </Card>
      )}

      <Card>
        <CardHeader title="History" sub="Every change, newest first. Changes to the supplier’s name, email or phone apply to all their services. This history can’t be edited." />
        <ol className="divide-y divide-line">
          {history.map((h) => (
            <li key={h.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 py-3 text-sm">
              <span>
                <span className="font-medium">{describeChange(h, currency.get(h.id))}</span>
                {h.serviceId === null && <span className="ml-2"><Badge>Supplier</Badge></span>}
                <span className="block text-[12.5px] text-muted">{describeVia(h)}</span>
              </span>
              <time dateTime={h.changedAt} className="text-[13px] whitespace-nowrap text-muted">{formatDateTime(h.changedAt)}</time>
            </li>
          ))}
        </ol>
        {!history.length && <p className="px-5 py-4 text-sm text-muted">No changes yet.</p>}
      </Card>

      {row && (
        <Card>
          <CardHeader title="Remove this service" sub="It stops being offered for this supplier. The supplier itself, their other services and this history are kept." />
          <ActionForm action={removeServiceAction} className="space-y-4 p-5">
            <input type="hidden" name="id" value={row.id} />
            <CheckboxPanel name="confirm" required>Yes, remove {title}</CheckboxPanel>
            <SubmitButton pendingLabel="Removing…">Remove service</SubmitButton>
          </ActionForm>
        </Card>
      )}
    </div>
  );
}

export default function SupplierServicePage(props: PageProps<"/staff/supplier-database/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Detail params={props.params} />
    </Suspense>
  );
}
