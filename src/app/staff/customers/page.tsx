import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Badge, Card, Notice, PageHeader, Skeleton, StatLink, Table } from "@/components/ui";
import { STAGE_LABEL } from "@/lib/platform/domain";
import { formatDate, gbp } from "@/lib/procurement/domain";
import { MonitorTabs } from "../_components/monitor-tabs";
import { loadCustomerMonitoring } from "./_data";

export const metadata: Metadata = { title: "Customers" };

async function Customers({ searchParams }: { searchParams: PageProps<"/staff/customers">["searchParams"] }) {
  const [sp, rows] = await Promise.all([searchParams, loadCustomerMonitoring()]);
  const atRiskOnly = sp.filter === "atrisk";
  const atRisk = rows.filter((x) => x.atRisk);
  const shown = (atRiskOnly ? atRisk : rows).sort((a, b) => Number(b.atRisk) - Number(a.atRisk) || b.m.spend - a.m.spend || a.org.name.localeCompare(b.org.name));
  const spend = rows.reduce((a, x) => a + x.m.spend, 0);
  const revenue = rows.reduce((a, x) => a + x.m.smbRevenue, 0);
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatLink label="Customer spend" value={gbp(spend)} href="/staff/customers" active={false} />
        <StatLink label="SMB revenue (markup)" value={gbp(revenue)} href="/staff/customers" active={false} />
        <StatLink label="At risk" value={atRisk.length} tone={atRisk.length ? "bad" : undefined} href={atRiskOnly ? "/staff/customers" : "/staff/customers?filter=atrisk"} active={atRiskOnly} />
        <StatLink label="Customers" value={rows.length} href="/staff/customers" active={false} />
      </div>
      {atRisk.length > 0 && !atRiskOnly && (
        <Notice tone="warn">
          <b>{atRisk.length} customer{atRisk.length === 1 ? " is" : "s are"} at risk</b>: no activity for over 60 days, or an average satisfaction below 3.5.{" "}
          <Link href="/staff/customers?filter=atrisk" className="underline underline-offset-2">Show them</Link>
        </Notice>
      )}
      <Card className="overflow-hidden">
        <Table head={["Business", "Route", "Status", "Spend", "Jobs", "Satisfaction", "Last active"]}>
          {shown.map(({ org, m, status, atRisk: risk }) => (
            <tr key={org.id}>
              <td>
                <Link href={`/staff/customers/${org.id}`} className="font-medium hover:underline">{org.name}</Link>
                {risk && <div><Badge tone="bad">At risk</Badge></div>}
              </td>
              <td>{org.stage ? STAGE_LABEL[org.stage] : <span className="text-muted">Not answered</span>}</td>
              <td><Badge tone={status.tone}>{status.label}</Badge></td>
              <td>{gbp(m.spend)}</td>
              <td>{m.jobs}<span className="text-muted"> of {m.requests}</span></td>
              <td className={m.csat != null && m.csat < 3.5 ? "font-semibold text-bad" : ""}>{m.csat == null ? <span className="text-muted">—</span> : `${m.csat.toFixed(1)} / 5`}</td>
              <td className="text-muted">{formatDate(m.lastActive)}</td>
            </tr>
          ))}
        </Table>
        {!shown.length && <p className="px-5 py-4 text-sm text-muted">No customers here.</p>}
      </Card>
      <p className="text-[12.5px] text-muted">Jobs: awarded requests, of all requests raised. Status: active within 30 days, quiet within 90, dormant after that.</p>
    </div>
  );
}

export default function StaffCustomers(props: PageProps<"/staff/customers">) {
  return (
    <>
      <PageHeader title="Customer monitoring" sub="Spend, satisfaction and who might need a call." />
      <MonitorTabs current="customers" />
      <Suspense fallback={<Skeleton className="h-80" />}>
        <Customers searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
