import Link from "next/link";
import { Badge, EmptyState, ButtonLink, Table } from "@/components/ui";
import { formatDate, gbp, stage, timeStatus, type ProcurementRequest, type Supplier } from "@/lib/procurement/domain";

export function RequestsTable({ requests, suppliers }: { requests: ProcurementRequest[]; suppliers: Supplier[] }) {
  if (!requests.length) {
    return (
      <EmptyState
        title="No requests yet"
        body="Describe what you need and SMB drafts the scope, finds approved suppliers and collects quotes."
        action={<ButtonLink href="/procurement/new">Start a request</ButtonLink>}
      />
    );
  }
  const name = (id: string | null) => suppliers.find((s) => s.id === id)?.name ?? "—";
  return (
    <Table head={["Request", "Stage", "Timing", "Supplier", "Price", "Needed by"]}>
      {requests.map((r) => {
        const st = stage(r);
        const ts = timeStatus(r);
        return (
          <tr key={r.id} className="hover:bg-tile">
            <td>
              <Link href={`/procurement/requests/${r.id}`} className="font-medium hover:underline">
                {r.title}
              </Link>
              <div className="text-[12.5px] text-muted">{r.category}{r.scopeType === "standard" && " · Standard order"}</div>
            </td>
            <td><Badge tone={st.tone}>{st.label}</Badge></td>
            <td>{ts.label === "—" ? <span className="text-muted">—</span> : <Badge tone={ts.tone}>{ts.label}</Badge>}</td>
            <td>{name(r.awardedTo)}</td>
            <td>{r.awardedPrice ? gbp(r.awardedPrice) : r.budget ? <span className="text-muted">Budget {gbp(r.budget)}</span> : "—"}</td>
            <td>{formatDate(r.neededBy)}</td>
          </tr>
        );
      })}
    </Table>
  );
}
