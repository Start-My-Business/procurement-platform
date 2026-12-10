import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ButtonLink, Card, EmptyState, LinkTabs, Notice, PageHeader, Skeleton, Table } from "@/components/ui";
import { BATCH_SIZE, clientStage, rankClients, STAGE, type ClientStage } from "@/lib/practice/domain";
import { getPracticeRepo } from "@/lib/practice/repo";
import { formatDate } from "@/lib/procurement/domain";
import { requirePractice } from "@/lib/session";
import { bulkAction } from "../actions";
import { SampleBadge, Score, StageBadge } from "../_components";
import { SelectAll } from "./select-all";

export const metadata: Metadata = { title: "Client book" };

const FILTERS: { id: string; label: string; stages: ClientStage[] | null }[] = [
  { id: "all", label: "All", stages: null },
  { id: "ask", label: "To ask", stages: ["to_ask", "no_email", "declined"] },
  { id: "waiting", label: "Waiting", stages: ["asked"] },
  { id: "check", label: "Ready to check", stages: ["to_check", "no_number"] },
  { id: "checked", label: "Checked", stages: ["checked", "sent"] },
  { id: "joined", label: "Joined", stages: ["joined"] },
  { id: "elsewhere", label: "Other practice", stages: ["elsewhere"] },
];

async function Book({ searchParams }: { searchParams: PageProps<"/practice/clients">["searchParams"] }) {
  const session = await requirePractice();
  const [sp, clients] = await Promise.all([searchParams, (await getPracticeRepo(session)).listClients()]);
  const imported = typeof sp.imported === "string" ? Number(sp.imported) : null;
  if (!clients.length) {
    return (
      <EmptyState
        title="No clients yet"
        body="Import a CSV exported from your practice software."
        action={<ButtonLink href="/practice/import">Import clients</ButtonLink>}
      />
    );
  }
  const filter = FILTERS.find((f) => f.id === sp.show) ?? FILTERS[0];
  const shown = rankClients(clients).filter((c) => !filter.stages || filter.stages.includes(clientStage(c)));
  return (
    <div className="space-y-4">
      {imported != null && Number.isFinite(imported) && (
        <div role="status">
          <Notice tone="good">Imported {imported} client{imported === 1 ? "" : "s"}. Next, tick the ones to ask for consent.</Notice>
        </div>
      )}
      {sp.removed === "1" && (
        <div role="status">
          <Notice tone="good">Client removed, with their health check and consent record.</Notice>
        </div>
      )}
      <LinkTabs
        label="Show clients"
        current={filter.id}
        tabs={FILTERS.map((f) => ({
          id: f.id,
          label: `${f.label} (${f.stages ? clients.filter((c) => f.stages!.includes(clientStage(c))).length : clients.length})`,
          href: f.id === "all" ? "/practice/clients" : `/practice/clients?show=${f.id}`,
        }))}
      />
      <ActionForm action={bulkAction}>
        <Card className="overflow-hidden">
          <Table head={[<SelectAll key="all" />, "Client", "Company number", "Health score", "Serious findings", "Status", "Next"]}>
            {shown.map((c) => {
              const stage = clientStage(c);
              return (
                <tr key={c.id}>
                  <td>
                    <input type="checkbox" name="ids" value={c.id} aria-label={`Select ${c.name}`} className="size-4 accent-[var(--char)]" />
                  </td>
                  <td>
                    <Link href={`/practice/clients/${c.id}`} className="font-medium hover:underline">{c.name}</Link>
                    {c.contactEmail && <span className="block text-[12px] text-muted">{c.contactEmail}</span>}
                  </td>
                  <td>
                    {c.companyNumber ?? <span className="text-muted">None</span>}
                    {c.chName && (
                      <span className="block text-[12px] text-muted">
                        {c.chName} <SampleBadge show={c.chSample} />
                      </span>
                    )}
                  </td>
                  <td><Score client={c} /></td>
                  <td>{c.audit ? c.audit.high : <span className="text-muted">—</span>}</td>
                  <td>
                    <StageBadge client={c} />
                    {stage === "asked" && c.consentAskedAt && <span className="block text-[12px] text-muted">Asked {formatDate(c.consentAskedAt)}</span>}
                  </td>
                  <td className="max-w-56 text-[13px] text-muted">{STAGE[stage].next}</td>
                </tr>
              );
            })}
          </Table>
          {!shown.length && <p className="px-5 py-4 text-sm text-muted">No clients here.</p>}
        </Card>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">With the ticked clients:</span>
          <SubmitButton name="do" value="ask" variant="secondary" pendingLabel="Working…">Ask for consent</SubmitButton>
          <SubmitButton name="do" value="check" pendingLabel="Running health checks…">Run health checks</SubmitButton>
          <SubmitButton name="do" value="send" variant="secondary" pendingLabel="Working…">Send results</SubmitButton>
        </div>
        <p className="mt-2 text-[12.5px] text-muted">
          Health checks run only for clients who&apos;ve agreed and have a company number, {BATCH_SIZE} at a time. Anyone else you tick is skipped, and we say why.
        </p>
      </ActionForm>
    </div>
  );
}

export default function ClientBook(props: PageProps<"/practice/clients">) {
  return (
    <>
      <PageHeader title="Client book" sub="Ranked by health score, weakest first." action={<ButtonLink href="/practice/import" variant="secondary">Import clients</ButtonLink>} />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Book searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
