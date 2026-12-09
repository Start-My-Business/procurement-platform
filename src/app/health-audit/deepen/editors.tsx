"use client";
// Upload a document for Claude to read, then check and save what it found. Without Claude (or if
// it can't read the file) the owner types the same form. The file itself isn't kept.
import { useActionState } from "react";
import { ActionForm, FileInput, SubmitButton } from "@/components/action-form";
import { Button, Card, CardHeader, Field, Input, Notice, Select } from "@/components/ui";
import type { ExtractedAccounts, ExtractedContract } from "@/lib/audit/ai";
import { readAccountsAction, readContractAction, saveAccountsAction, saveContractAction, type ReadState } from "../actions";

function UploadBox({ formAction, pending, label, state }: { formAction: (f: FormData) => void; pending: boolean; label: string; state: ReadState<unknown> }) {
  return (
    <form action={formAction} className="space-y-3" aria-busy={pending}>
      <Field label={label} htmlFor="file" hint="PDF, up to 10 MB. Claude reads it to fill in the form below; we don’t keep the file.">
        <FileInput id="file" name="file" accept="application/pdf" required />
      </Field>
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? "Reading…" : "Read it for me"}
      </Button>
      {state.error && (
        <div role="alert">
          <Notice tone="bad">{state.error}</Notice>
        </div>
      )}
      {state.note && (
        <div role="status">
          <Notice tone="brand">{state.note}</Notice>
        </div>
      )}
    </form>
  );
}

const FIELDS = [
  ["turnover", "Turnover"],
  ["netProfit", "Profit (or loss) for the year", "Use a minus sign for a loss."],
  ["cash", "Cash at bank"],
  ["debtors", "Debtors", "Money owed to you."],
  ["creditors", "Creditors due within one year", "What you owe within a year."],
  ["netAssets", "Net assets", "Use a minus sign for net liabilities."],
] as const;

function YearFields({ prefix, v, required }: { prefix: string; v: Partial<Record<string, number | string | null>> | null; required: boolean }) {
  const val = (k: string) => (v?.[k] == null ? "" : String(v[k]));
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Year end" htmlFor={`${prefix}periodEnd`}>
        <Input id={`${prefix}periodEnd`} name={`${prefix}periodEnd`} type="date" defaultValue={val("periodEnd")} required={required} />
      </Field>
      {FIELDS.map(([k, label, hint]) => (
        <Field key={k} label={`${label} (£)`} htmlFor={`${prefix}${k}`} hint={hint}>
          <Input id={`${prefix}${k}`} name={`${prefix}${k}`} type="number" step="1" inputMode="numeric" defaultValue={val(k)} />
        </Field>
      ))}
    </div>
  );
}

export function AccountsEditor({ aiEnabled }: { aiEnabled: boolean }) {
  const [state, formAction, pending] = useActionState(readAccountsAction, {} as ReadState<ExtractedAccounts>);
  const v = state.values ?? null;
  return (
    <div className="space-y-5">
      {aiEnabled ? (
        <Card className="p-5">
          <UploadBox formAction={formAction} pending={pending} label="Upload your latest filed accounts" state={state} />
        </Card>
      ) : (
        <Notice>Claude isn’t connected, so type the figures from your latest accounts. They’re on the balance sheet and profit and loss pages.</Notice>
      )}
      <Card key={state.stamp ?? 0}>
        <CardHeader title="Your figures" sub="Leave blank anything you don’t have. Small companies often file without a profit and loss account." />
        <ActionForm action={saveAccountsAction} className="space-y-5 p-5">
          <input type="hidden" name="source" value={v ? "document" : "typed"} />
          <h3 className="text-sm font-semibold">Latest year</h3>
          <YearFields prefix="" v={v?.current ?? null} required />
          <h3 className="text-sm font-semibold">Year before (optional, for trends)</h3>
          <YearFields prefix="prev_" v={v?.previous ?? null} required={false} />
          <SubmitButton pendingLabel="Saving…">Save figures</SubmitButton>
        </ActionForm>
      </Card>
    </div>
  );
}

const yn = (b: boolean | null | undefined) => (b == null ? "" : b ? "yes" : "no");
function YesNo({ name, label, hint, value }: { name: string; label: string; hint?: string; value: boolean | null | undefined }) {
  return (
    <Field label={label} htmlFor={name} hint={hint}>
      <Select id={name} name={name} defaultValue={yn(value)}>
        <option value="">Not sure / not relevant</option>
        <option value="yes">Yes</option>
        <option value="no">No</option>
      </Select>
    </Field>
  );
}

export function ContractEditor({ aiEnabled }: { aiEnabled: boolean }) {
  const [state, formAction, pending] = useActionState(readContractAction, {} as ReadState<ExtractedContract>);
  const v = state.values ?? null;
  return (
    <div className="space-y-5">
      {aiEnabled ? (
        <Card className="p-5">
          <UploadBox formAction={formAction} pending={pending} label="Upload a contract" state={state} />
        </Card>
      ) : (
        <Notice>Claude isn’t connected, so answer the checklist from the contract yourself.</Notice>
      )}
      <Card key={state.stamp ?? 0}>
        <CardHeader title="Contract checklist" sub="Leases, supplier agreements, card terminals, software, insurance: anything that renews or that a buyer would ask about." />
        <ActionForm action={saveContractAction} className="grid gap-4 p-5 sm:grid-cols-2">
          <input type="hidden" name="source" value={v ? "document" : "typed"} />
          <Field label="What it is" htmlFor="title">
            <Input id="title" name="title" required maxLength={80} defaultValue={v?.title ?? ""} placeholder="e.g. Office lease" />
          </Field>
          <Field label="Who it’s with" htmlFor="counterparty">
            <Input id="counterparty" name="counterparty" maxLength={120} defaultValue={v?.counterparty ?? ""} />
          </Field>
          <Field label="Next renewal or end date" htmlFor="renewalDate">
            <Input id="renewalDate" name="renewalDate" type="date" defaultValue={v?.renewalDate ?? ""} />
          </Field>
          <YesNo name="autoRenews" label="Renews automatically unless you give notice?" value={v?.autoRenews} />
          <Field label="Notice needed (days)" htmlFor="noticeDays">
            <Input id="noticeDays" name="noticeDays" type="number" min={0} max={730} defaultValue={v?.noticeDays ?? ""} />
          </Field>
          <YesNo name="changeOfControl" label="Can they end or change it if you sell the business?" value={v?.changeOfControl} />
          <YesNo name="confidentiality" label="Does it protect your confidential information?" value={v?.confidentiality} />
          <YesNo name="ipAssignment" label="If they create work for you, do you own it?" value={v?.ipAssignment} />
          <div className="sm:col-span-2">
            <SubmitButton pendingLabel="Saving…">Save contract</SubmitButton>
          </div>
        </ActionForm>
      </Card>
    </div>
  );
}
