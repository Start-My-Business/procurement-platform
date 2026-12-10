import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, CardHeader, Field, Input, Notice, PageHeader, Skeleton, Table } from "@/components/ui";
import { isDemoMode } from "@/lib/env";
import { getStaffPracticeRepo } from "@/lib/practice/repo";
import { formatDate, gbp } from "@/lib/procurement/domain";
import { requireStaff } from "@/lib/session";
import { addPracticeAction, inviteAccountantAction } from "./actions";

export const metadata: Metadata = { title: "Practices" };

async function Practices() {
  const session = await requireStaff();
  const repo = await getStaffPracticeRepo(session);
  const [signedOff, rows] = await Promise.all([repo.signedOff(), repo.list()]);
  const total = rows.reduce((a, r) => a + r.referred.inProgress + r.referred.completed, 0);
  return (
    <div className="space-y-6">
      {!signedOff ? (
        <Notice tone="warn">
          <b>Practices are switched off on the live site.</b> They can&apos;t be added, and no client lists imported, until SMB has legal sign-off on the lawful
          basis for practice data and on how referral fees are disclosed (decision B6). A database admin then sets practice_settings.signed_off.
        </Notice>
      ) : isDemoMode ? (
        <Notice tone="neutral">Demo mode: practices and their clients are sample data.</Notice>
      ) : null}

      <Card className="overflow-hidden">
        <CardHeader title="Accountancy practices" sub={`${rows.length} practice${rows.length === 1 ? "" : "s"}. ${gbp(total)} referred revenue in all.`} />
        <Table head={["Practice", "Accountants", "Clients", "Agreed", "Checked", "Joined", "Referred revenue", ""]}>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <span className="font-medium">{r.name}</span>
                <span className="block text-[12px] text-muted">Added {formatDate(r.createdAt)}</span>
              </td>
              <td className="text-[13px]">
                {r.accountants.map((a) => <span key={a} className="block">{a}</span>)}
                {r.pending.map((p) => (
                  <span key={p.email + p.createdAt} className="block text-muted">
                    {p.email} <Badge tone={p.expired ? "bad" : "warn"}>{p.expired ? "Invitation expired" : "Invited"}</Badge>
                  </span>
                ))}
                {!r.accountants.length && !r.pending.length && <span className="text-muted">None</span>}
              </td>
              <td>{r.clients}</td>
              <td>{r.consented}</td>
              <td>{r.checked}</td>
              <td>{r.joined}</td>
              <td>
                {gbp(r.referred.inProgress + r.referred.completed)}
                <span className="block text-[12px] text-muted">{gbp(r.referred.completed)} completed</span>
              </td>
              <td>
                <details>
                  <summary className="cursor-pointer text-sm font-semibold">Invite an accountant</summary>
                  <ActionForm action={inviteAccountantAction} className="mt-2 w-64 space-y-2">
                    <input type="hidden" name="practiceId" value={r.id} />
                    <input type="hidden" name="name" value={r.name} />
                    <Field label="Email" htmlFor={`inv-${r.id}`}>
                      <Input id={`inv-${r.id}`} name="email" type="email" required />
                    </Field>
                    <SubmitButton size="sm" pendingLabel="Sending…">Send invitation</SubmitButton>
                  </ActionForm>
                </details>
              </td>
            </tr>
          ))}
        </Table>
        {!rows.length && <p className="px-5 py-4 text-sm text-muted">No practices yet.</p>}
      </Card>

      <Card>
        <CardHeader title="Add a practice" sub="We email the first accountant an invitation. Nobody can sign up as a practice on their own." />
        <ActionForm action={addPracticeAction} className="grid gap-3 px-5 pb-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label="Practice name" htmlFor="pr-name">
            <Input id="pr-name" name="name" required minLength={2} maxLength={120} disabled={!signedOff} />
          </Field>
          <Field label="Accountant's email" htmlFor="pr-email">
            <Input id="pr-email" name="email" type="email" required disabled={!signedOff} />
          </Field>
          <SubmitButton pendingLabel="Adding…">Add and invite</SubmitButton>
        </ActionForm>
      </Card>
      <p className="text-[12.5px] text-muted">
        Referred revenue: what each practice&apos;s referred clients pay (the customer price) for work awarded after they joined, in progress and completed.
        Referral fees aren&apos;t worked out here yet (decision B6).
      </p>
    </div>
  );
}

export default function StaffPracticesPage() {
  return (
    <>
      <PageHeader title="Practices" sub="Accountancy practices, their client books and the revenue they've referred." />
      <Suspense fallback={<Skeleton className="h-80" />}>
        <Practices />
      </Suspense>
    </>
  );
}
