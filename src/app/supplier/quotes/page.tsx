import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Badge, Card, EmptyState, PageHeader, Skeleton, Table } from "@/components/ui";
import { categoryLabel, formatDate, gbp } from "@/lib/procurement/domain";
import { rfqBadge } from "@/lib/procurement/supplier";
import { loadSupplier } from "../_data";

export const metadata: Metadata = { title: "Quotes" };

async function List() {
  const { work } = await loadSupplier();
  const rfqs = work.filter((w) => w.scopeType === "custom" && (w.invite || w.quote));
  if (!rfqs.length) return <EmptyState title="No quote requests yet" body="When a customer asks you to quote, it appears here and we email you." />;
  const open = rfqs.filter((w) => w.status === "quotes");
  const closed = rfqs.filter((w) => w.status !== "quotes");
  const table = (rows: typeof rfqs) => (
    <Table head={["Request", "Quotes due", "Needed by", "Your quote", "Status"]}>
      {rows.map((w) => {
        const b = rfqBadge(w);
        return (
          <tr key={w.id} className="hover:bg-tile">
            <td>
              <Link href={`/supplier/quotes/${w.id}`} className="font-medium hover:underline">{w.title}</Link>
              <div className="text-[12.5px] text-muted">{categoryLabel(w.category)}{w.base && " · Customised standard scope"}</div>
            </td>
            <td className="whitespace-nowrap">{formatDate(w.quoteDeadline)}</td>
            <td className="whitespace-nowrap">{formatDate(w.neededBy)}</td>
            <td>{w.quote ? gbp(w.quote.supplierPrice) : "—"}</td>
            <td><Badge tone={b.tone}>{b.label}</Badge></td>
          </tr>
        );
      })}
    </Table>
  );
  return (
    <div className="space-y-6">
      <Card className="overflow-hidden">
        <h2 className="border-b border-line px-5 py-3.5 text-[15px] font-semibold">Open</h2>
        {open.length ? table(open) : <p className="px-5 py-4 text-sm text-muted">No open quote requests at the moment.</p>}
      </Card>
      {closed.length > 0 && (
        <Card className="overflow-hidden">
          <h2 className="border-b border-line px-5 py-3.5 text-[15px] font-semibold">Closed</h2>
          {table(closed)}
        </Card>
      )}
    </div>
  );
}

export default function QuotesPage() {
  return (
    <>
      <PageHeader title="Quotes" sub="Custom scopes customers have asked you to price. Quote a fixed price; your terms are attached automatically." />
      <Suspense fallback={<Skeleton className="h-80" />}>
        <List />
      </Suspense>
    </>
  );
}
