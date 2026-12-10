"use client";
// Import in two steps: read the file and show what would happen, then import the new clients.
import { useActionState } from "react";
import { ActionForm, FileInput, PendingSteps, SubmitButton } from "@/components/action-form";
import { Badge, Card, Field, Notice, Table, Textarea } from "@/components/ui";
import { ROW_PLAN_LABEL, toImport } from "@/lib/practice/domain";
import { importAction, previewImportAction, type PreviewState } from "../actions";

export function ImportForm({ sampleCsv }: { sampleCsv: string }) {
  const [state, action, pending] = useActionState<PreviewState, FormData>(previewImportAction, {});
  const rows = state.rows ?? [];
  const adding = toImport(rows);
  return (
    <div className="space-y-6">
      <form action={action} className="space-y-4" aria-busy={pending}>
        <Field label="CSV file" htmlFor="file" hint="Exported from your practice software. The first row must be the column names. Up to 1 MB.">
          <FileInput id="file" name="file" accept=".csv,text/csv,text/plain" maxMb={1} />
        </Field>
        <Field label="Or paste your list" htmlFor="csv" hint="Columns: Client name (required), Company number, Contact name, Contact email, Website.">
          <Textarea id="csv" name="csv" rows={6} placeholder={sampleCsv} className="font-mono text-[13px]" />
        </Field>
        <SubmitButton pendingLabel="Checking the list…">Check the list</SubmitButton>
        {pending && <p role="status" className="text-sm text-muted">Matching company numbers with Companies House…</p>}
        {state.error && (
          <div role="alert">
            <Notice tone="bad">{state.error}</Notice>
          </div>
        )}
      </form>

      {rows.length > 0 && (
        <section aria-labelledby="preview" className="space-y-3">
          <h2 id="preview" className="text-lg font-bold">
            {rows.length} row{rows.length === 1 ? "" : "s"} read. {adding.length} to add.
          </h2>
          {state.tooMany && <Notice tone="warn">Only the first 500 rows were read. Import the rest in another file.</Notice>}
          {!!state.problems?.length && (
            <Notice tone="warn">
              <ul className="list-disc pl-5">
                {state.problems.slice(0, 10).map((p) => <li key={p}>{p}</li>)}
              </ul>
              {state.problems.length > 10 && <p>And {state.problems.length - 10} more.</p>}
            </Notice>
          )}
          <Card className="overflow-hidden">
            <Table head={["Row", "Client", "Company number", "Companies House", "Contact email", "What happens"]}>
              {rows.map((r) => (
                <tr key={r.line}>
                  <td className="text-muted">{r.line}</td>
                  <td className="font-medium">{r.name}</td>
                  <td>
                    {r.companyNumber ?? (r.badNumber ? <span className="text-bad">“{r.badNumber}” isn&apos;t a company number</span> : <span className="text-muted">None</span>)}
                  </td>
                  <td>
                    {r.ch ? (
                      <>
                        {r.ch.name}
                        {r.ch.status && <span className="text-muted"> ({r.ch.status})</span>} {r.ch.sample && <Badge tone="warn">Sample</Badge>}
                        {r.ch.foundByName && <span className="block text-[12px] text-muted">Number found from the name</span>}
                      </>
                    ) : r.companyNumber && r.chChecked ? (
                      <span className="text-bad">Not found</span>
                    ) : (
                      <span className="text-muted">Not checked</span>
                    )}
                  </td>
                  <td>{r.contactEmail ?? <span className="text-muted">None</span>}</td>
                  <td><Badge tone={ROW_PLAN_LABEL[r.plan].tone}>{ROW_PLAN_LABEL[r.plan].label}</Badge></td>
                </tr>
              ))}
            </Table>
          </Card>
          <p className="text-[12.5px] text-muted">
            Duplicates are skipped. A company another practice already brought to SMB is added to your list, marked as theirs: you can&apos;t ask for consent
            or be credited for it.
          </p>
          {adding.length > 0 && (
            <ActionForm action={importAction}>
              <input type="hidden" name="rows" value={JSON.stringify(adding.map((r) => ({ name: r.name, companyNumber: r.companyNumber, contactName: r.contactName, contactEmail: r.contactEmail, website: r.website, ch: r.ch ? { name: r.ch.name, status: r.ch.status, sample: r.ch.sample } : null })))} />
              <SubmitButton pendingLabel="Importing…">Import {adding.length} client{adding.length === 1 ? "" : "s"}</SubmitButton>
              <PendingSteps title="Importing" steps={["Checking for duplicates", "Adding your clients"]} />
            </ActionForm>
          )}
        </section>
      )}
    </div>
  );
}
