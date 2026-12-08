import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, EmptyState, Notice, PageHeader, Skeleton } from "@/components/ui";
import { listOutbox } from "@/lib/email";
import { isEmailEnabled } from "@/lib/env";
import { formatDateTime } from "@/lib/platform/domain";
import { requireStaff } from "@/lib/session";

export const metadata: Metadata = { title: "Email outbox" };

async function Outbox() {
  await requireStaff();
  if (isEmailEnabled) {
    return <Notice tone="neutral">Emails are sent through Resend. See them in the Resend dashboard.</Notice>;
  }
  const emails = listOutbox();
  if (!emails.length) return <EmptyState title="No emails yet" body="Emails the platform would have sent appear here." />;
  return (
    <Card>
      <ul className="divide-y divide-line">
        {emails.map((e) => (
          <li key={e.id} className="px-5 py-3">
            <details>
              <summary className="cursor-pointer">
                <span className="font-medium">{e.subject}</span>
                <span className="block text-[13px] text-muted">To {e.to} · {formatDateTime(e.at)}</span>
              </summary>
              <pre className="mt-3 rounded-xl bg-tile p-4 font-sans text-sm whitespace-pre-wrap">{e.text}</pre>
            </details>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function StaffOutbox() {
  return (
    <>
      <PageHeader title="Email outbox" sub="Without an email provider, emails are kept here instead of being sent. Clears when the server restarts." />
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Outbox />
      </Suspense>
    </>
  );
}
