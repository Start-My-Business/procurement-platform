import type { Metadata } from "next";
import { Suspense } from "react";
import { Badge, Card, PageHeader, Skeleton, Table } from "@/components/ui";
import { getRepo } from "@/lib/procurement/repo";
import { requireCustomer } from "@/lib/session";

export const metadata: Metadata = { title: "Approved suppliers" };

const pct = (n: number | null) => (n == null ? "new" : `${Math.round(n)}%`);

async function List() {
  const suppliers = await (await getRepo(await requireCustomer())).listSuppliers();
  return (
    <Card className="overflow-hidden">
      <Table head={["Supplier", "Services", "Time", "Quality", "Satisfaction", "Jobs", "Usual days", "Price"]}>
        {suppliers.map((s) => (
          <tr key={s.id}>
            <td>
              <div className="font-medium">{s.name}</div>
              <div className="text-[12.5px] text-muted">
                {s.location}
                {s.regulatedBy && <> · Regulated by {s.regulatedBy}</>}
              </div>
            </td>
            <td>
              {s.matchable.length ? (
                <div className="flex max-w-xs flex-wrap gap-1">
                  {s.matchable.map((c) => <Badge key={c}>{c}</Badge>)}
                </div>
              ) : (
                <span className="text-[12.5px] text-muted">Not taking new requests right now</span>
              )}
            </td>
            <td>{s.kpiTime != null ? pct(s.kpiTime) : s.onTimePct != null ? `${s.onTimePct}%` : "new"}</td>
            <td>{s.kpiQuality != null ? pct(s.kpiQuality) : s.quality != null ? `${s.quality.toFixed(1)} / 5` : "new"}</td>
            <td>{s.csat != null ? `${s.csat.toFixed(1)} / 5` : "new"}</td>
            <td>{s.jobs}</td>
            <td>{s.typicalDays ?? "—"}</td>
            <td>{s.priceBand ?? "—"}</td>
          </tr>
        ))}
      </Table>
      <p className="px-5 py-3 text-[12.5px] text-muted">
        Time: quotes sent on time and jobs finished by the agreed date. Quality: jobs with no work returned for supplier error. Satisfaction: the average of customers’ sign-off ratings. Measured over the last 12 months.
        Services listed are the ones SMB has checked the supplier’s insurance and registrations for, and they’re in date today.
      </p>
    </Card>
  );
}

export default function SuppliersPage() {
  return (
    <>
      <PageHeader title="Approved suppliers" sub="Only suppliers on this list, with their compliance documents checked and in date, are matched to requests. Ratings update each time you sign work off." />
      <Suspense fallback={<Skeleton className="h-80" />}>
        <List />
      </Suspense>
    </>
  );
}
