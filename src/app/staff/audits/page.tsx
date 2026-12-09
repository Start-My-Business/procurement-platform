import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, CardHeader, Field, Input, PageHeader, Skeleton, Stat, Table } from "@/components/ui";
import { healthStatus } from "@/lib/audit/domain";
import { getStaffAuditRepo } from "@/lib/audit/repo";
import { formatDate } from "@/lib/procurement/domain";
import { requireStaff } from "@/lib/session";
import { setFixShareAction } from "./actions";

export const metadata: Metadata = { title: "Health audits" };

async function Audits() {
  const repo = await getStaffAuditRepo(await requireStaff());
  const [rows, share] = await Promise.all([repo.list(), repo.fixShare()]);
  // One row per business: its latest audit (rows come newest first).
  const byOrg = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!byOrg.has(r.orgId)) byOrg.set(r.orgId, r);
  const shown = [...byOrg.values()];
  const open = shown.reduce((a, r) => a + r.open, 0);
  const high = shown.reduce((a, r) => a + r.high, 0);
  const inProgress = shown.reduce((a, r) => a + r.inProgress, 0);
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Businesses audited" value={shown.length} note={`${rows.length} audit${rows.length === 1 ? "" : "s"} run in all`} />
        <Stat label="Open findings" value={open} note="Not yet being dealt with" />
        <Stat label="High priority, open" value={high} tone={high ? "bad" : undefined} note="Worth a call" />
        <Stat label="With SMB" value={inProgress} note="Findings linked to a request" />
      </div>
      <Card className="overflow-hidden">
        <Table head={["Business", "Company", "Latest audit", "Score", "Open", "High", "With SMB", "Done"]}>
          {shown.map((r) => {
            const s = healthStatus(r.overall);
            return (
              <tr key={r.id}>
                <td>
                  <Link href={`/staff/customers/${r.orgId}`} className="font-medium hover:underline">{r.orgName}</Link>
                </td>
                <td>{r.companyName}</td>
                <td className="text-muted">{formatDate(r.createdAt.slice(0, 10))}</td>
                <td>
                  {r.overall == null ? <span className="text-muted">—</span> : `${r.overall}/100`} <Badge tone={s.tone}>{s.label}</Badge>
                  <div className="text-[12px] text-muted">{r.coverage} of 8 pillars</div>
                </td>
                <td>{r.open}</td>
                <td className={r.high ? "font-semibold text-bad" : ""}>{r.high}</td>
                <td>{r.inProgress}</td>
                <td>{r.done}</td>
              </tr>
            );
          })}
        </Table>
        {!shown.length && <p className="px-5 py-4 text-sm text-muted">No business has run an audit yet. Signed-out audits appear here once the visitor signs up.</p>}
      </Card>
      <Card>
        <CardHeader title="SEO fixes through WordPress" sub="How many of the SEO issues on each audit an owner can have fixed automatically (safest first: missing image alt text). The rest go to “Let SMB handle this”. Placeholder: see DECISIONS.md P3-20." />
        <ActionForm action={setFixShareAction} className="flex flex-wrap items-end gap-3 px-5 pb-5">
          <Field label="Share of issues (%)" htmlFor="percent">
            <Input id="percent" name="percent" type="number" min={0} max={100} step={1} defaultValue={Math.round(share * 100)} className="w-28" required />
          </Field>
          <SubmitButton variant="secondary" pendingLabel="Saving…">Save</SubmitButton>
        </ActionForm>
      </Card>
    </div>
  );
}

export default function StaffAuditsPage() {
  return (
    <>
      <PageHeader title="Health audits" sub="Each business’s latest audit, and what’s been done about it." />
      <Suspense fallback={<Skeleton className="h-80" />}>
        <Audits />
      </Suspense>
    </>
  );
}
