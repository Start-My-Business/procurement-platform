"use client";
// Import a file in three steps: choose it, check the preview (tick, untick, correct), import.
// Outside demo mode the browser uploads the file straight to storage with a one-time link; the
// server then reads it. Nothing is saved to the supplier table until "Import".
import Link from "next/link";
import { useId, useRef, useState, useTransition } from "react";
import { Badge, Button, Card, Field, Input, Notice, Select, Textarea, cx } from "@/components/ui";
import { CATEGORIES } from "@/lib/procurement/domain";
import { CURRENCIES, FIELD_LABEL, money } from "@/lib/supplier-db/domain";
import { ACCEPT, canImport, FILE_KIND_LABEL, KIND_LABEL, MAX_FILE_BYTES, type FieldChange, type PlanKind, type PlannedRow } from "@/lib/supplier-db/import";
import { confirmImportAction, readImportAction, recheckImportAction, startImportAction, type ImportState, type ImportView } from "./actions";

const ORDER: PlanKind[] = ["invalid", "new_supplier", "new_service", "change", "managed", "same"];
const KIND_HINT: Record<PlanKind, string> = {
  invalid: "These can’t be imported until they’re fixed. Select Edit to correct them.",
  new_supplier: "Suppliers not in the table yet. They’re added as not approved, so they get no jobs until staff approve them.",
  new_service: "New rows for suppliers already in the table.",
  change: "Rows already in the table that this file changes. The old value is kept in the row’s history.",
  managed: "Rows that mirror a self-registered supplier’s own package. They manage this price in their portal, so a file can’t change it.",
  same: "Rows already in the table with the same details. Nothing to import.",
};
const KIND_TONE: Record<PlanKind, "bad" | "good" | "neutral" | "warn"> = { invalid: "bad", new_supplier: "good", new_service: "good", change: "warn", managed: "neutral", same: "neutral" };

type EditRow = PlannedRow & { priceText?: string };

const changeText = (c: FieldChange) => {
  const v = (x: string | null) => (x == null || x === "" ? "blank" : c.field === "price" ? Number(x).toLocaleString("en-GB", { maximumFractionDigits: 2 }) : x);
  return `${FIELD_LABEL[c.field]}: ${v(c.from)} → ${v(c.to)}`;
};

export function ImportForm({ demo, claude }: { demo: boolean; claude: boolean }) {
  const [state, setState] = useState<ImportState>({});
  const [rows, setRows] = useState<EditRow[]>([]);
  const [dirty, setDirty] = useState(false);
  const [pending, start] = useTransition();
  const [step, setStep] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const supplierRef = useRef<HTMLInputElement>(null);
  const view = state.view;
  const maxMb = demo ? 10 : MAX_FILE_BYTES / 1024 / 1024;

  const show = (s: ImportState) => {
    setState(s);
    if (s.view) {
      setRows(s.view.rows);
      setDirty(false);
    }
  };

  const read = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) return setState({ error: "Choose a file to import." });
    if (file.size > maxMb * 1024 * 1024) return setState({ error: `The file must be ${maxMb} MB or smaller. This one is ${(file.size / 1024 / 1024).toFixed(1)} MB.` });
    start(async () => {
      setStep("Uploading the file…");
      const s = await startImportAction({ fileName: file.name, size: file.size });
      if (s.error || !s.id) {
        setStep(null);
        return setState({ error: s.error ?? "Something went wrong. Try again." });
      }
      const fd = new FormData();
      fd.set("importId", s.id);
      fd.set("supplierName", supplierRef.current?.value ?? "");
      if (s.uploadUrl) {
        const body = new FormData();
        body.append("cacheControl", "3600");
        body.append("", file);
        const up = await fetch(s.uploadUrl, { method: "PUT", body, headers: { "x-upsert": "false" } }).catch(() => null);
        if (!up?.ok) {
          setStep(null);
          return setState({ error: "The file couldn’t be uploaded. Check your connection and try again." });
        }
      } else fd.set("file", file);
      setStep(claude ? "Reading the file. A PDF or photo can take a minute…" : "Reading the file…");
      show(await readImportAction({}, fd));
      setStep(null);
    });
  };

  const meta = (v: ImportView) => ({ importId: v.importId, fileName: v.fileName, fileKind: v.fileKind, readBy: v.readBy, notes: v.notes, tooMany: v.tooMany });
  const payload = () => rows.map((r) => ({ ...r, price: r.priceText ?? r.price }));
  const recheck = () => view && start(async () => show(await recheckImportAction(meta(view), payload())));
  const confirm = () => view && start(async () => show(await confirmImportAction(meta(view), payload())));
  const reset = () => {
    setState({});
    setRows([]);
    setDirty(false);
  };

  const update = (i: number, patch: Partial<EditRow>, edit = true) => {
    setRows((rs) => rs.map((r, n) => (n === i ? { ...r, ...patch } : r)));
    if (edit) setDirty(true);
  };

  if (state.done) {
    const d = state.done;
    return (
      <div className="space-y-4" role="status">
        <Notice tone="good">
          Imported. {d.added} row{d.added === 1 ? "" : "s"} added and {d.updated} changed. Each change is in its row’s history as “from a file import”, with the file name.
        </Notice>
        {d.skipped.length > 0 && (
          <Notice tone="warn">
            <ul className="list-disc pl-5">{d.skipped.map((s) => <li key={s}>{s}</li>)}</ul>
          </Notice>
        )}
        <div className="flex flex-wrap gap-3">
          <Link href="/staff/supplier-database?source=file_import" className="font-semibold underline underline-offset-2">See imported rows in the table</Link>
          <button type="button" onClick={reset} className="font-semibold underline underline-offset-2">Import another file</button>
        </div>
      </div>
    );
  }

  if (!view) {
    return (
      <form onSubmit={read} className="space-y-4" aria-busy={pending}>
        <Field label="File" htmlFor="file" hint={`Excel, CSV, PDF, Word, a photo or scan (JPEG or PNG), or a saved email (.eml or .msg). Up to ${maxMb} MB.`}>
          <Input ref={fileRef} id="file" name="file" type="file" accept={ACCEPT} required />
        </Field>
        <Field label="Supplier (optional)" htmlFor="supplierName" hint="If the whole file is from one supplier, give their name. Rows with no supplier named use it.">
          <Input ref={supplierRef} id="supplierName" name="supplierName" maxLength={120} autoComplete="off" />
        </Field>
        {!claude && (
          <Notice tone="warn">Claude isn’t connected, so only price lists laid out as a table can be read: Excel, CSV, and PDFs or emails with a table in them. The columns are worked out from their headings and what’s in them; Supplier, Service, Price, Currency and Timeline are clearest. Photos and scans can’t be read.</Notice>
        )}
        <Button type="submit" disabled={pending}>{pending ? "Reading…" : "Read the file"}</Button>
        {step && <p role="status" aria-live="polite" className="text-sm text-muted">{step}</p>}
        {state.error && (
          <div role="alert">
            <Notice tone="bad">{state.error}</Notice>
          </div>
        )}
      </form>
    );
  }

  const ticked = rows.filter((r) => r.tick && canImport(r)).length;
  const counts = ORDER.map((k) => [k, rows.filter((r) => r.kind === k).length] as const).filter(([, n]) => n > 0);

  return (
    <div className="space-y-6">
      <Card className="space-y-3 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-bold">{view.fileName}</h2>
          <Badge>{FILE_KIND_LABEL[view.fileKind]}</Badge>
          <Badge tone={view.readBy === "claude" ? "warn" : "neutral"}>{view.readBy === "claude" ? "Read by Claude" : "Read by column headings"}</Badge>
        </div>
        <p className="text-sm">
          {rows.length} service{rows.length === 1 ? "" : "s"} found:{" "}
          {counts.map(([k, n], i) => (
            <span key={k}>
              {i > 0 && ", "}
              {n} {KIND_LABEL[k].toLowerCase()}
            </span>
          ))}
          . Nothing is saved until you select Import.
        </p>
        {view.readBy === "claude" && <p className="text-sm text-muted">Claude can misread a file. Check each row against the file before you import it.</p>}
        {view.tooMany && <Notice tone="warn">The file has more services than can be read at once, so some were left out. Split it into smaller files and import each one.</Notice>}
        {view.notes.length > 0 && (
          <Notice tone="neutral">
            <ul className="list-disc pl-5">{view.notes.map((n) => <li key={n}>{n}</li>)}</ul>
          </Notice>
        )}
      </Card>

      {ORDER.map((kind) => {
        const idx = rows.map((r, i) => [r, i] as const).filter(([r]) => r.kind === kind);
        if (!idx.length) return null;
        return <Section key={kind} kind={kind} rows={idx} update={update} />;
      })}

      <div className="sticky bottom-0 z-10 -mx-2 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-bg p-3 shadow-lg">
        {dirty ? (
          <>
            <Button type="button" onClick={recheck} disabled={pending}>{pending ? "Checking…" : "Check my changes"}</Button>
            <span className="text-sm text-muted">You’ve edited rows. Check them against the table before importing.</span>
          </>
        ) : (
          <>
            <Button type="button" onClick={confirm} disabled={pending || ticked === 0}>
              {pending ? "Importing…" : `Import ${ticked} row${ticked === 1 ? "" : "s"}`}
            </Button>
            <span className="text-sm text-muted">{ticked === 0 ? "Tick the rows to import." : "Only ticked rows are imported."}</span>
          </>
        )}
        <Button type="button" variant="ghost" onClick={reset} disabled={pending}>Start again</Button>
        {state.error && (
          <div role="alert" className="w-full">
            <Notice tone="bad">{state.error}</Notice>
          </div>
        )}
      </div>
    </div>
  );
}

function Section({ kind, rows, update }: { kind: PlanKind; rows: (readonly [EditRow, number])[]; update: (i: number, p: Partial<EditRow>, edit?: boolean) => void }) {
  const id = useId();
  const importable = rows.filter(([r]) => canImport(r));
  const all = importable.length > 0 && importable.every(([r]) => r.tick);
  return (
    <section aria-labelledby={id} className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <h3 id={id} className="text-base font-bold">
          <Badge tone={KIND_TONE[kind]}>{KIND_LABEL[kind]}</Badge> <span className="ml-1">{rows.length}</span>
        </h3>
        {importable.length > 1 && (
          <button type="button" className="text-sm font-semibold underline underline-offset-2" onClick={() => importable.forEach(([, i]) => update(i, { tick: !all }, false))}>
            {all ? "Untick all" : "Tick all"}
          </button>
        )}
      </div>
      <p className="text-sm text-muted">{KIND_HINT[kind]}</p>
      <Card className="relative overflow-x-auto">
        <table className="w-full min-w-[860px] border-collapse text-sm">
          <thead>
            <tr>
              {["Import", "Row", "Supplier", "Service", "Service type", "Price", "Timeline", kind === "change" ? "What changes" : "Notes", ""].map((h, n) => (
                <th key={n} scope="col" className="border-b border-line bg-tile px-3 py-2.5 text-left text-[13px] font-medium whitespace-nowrap text-muted">
                  {h || <span className="sr-only">Edit</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([r, i]) => (
              <Row key={i} r={r} i={i} update={update} />
            ))}
          </tbody>
        </table>
      </Card>
    </section>
  );
}

function Row({ r, i, update }: { r: EditRow; i: number; update: (i: number, p: Partial<EditRow>, edit?: boolean) => void }) {
  const [open, setOpen] = useState(r.kind === "invalid");
  const label = `${r.supplierName ?? "No supplier"}: ${r.serviceName ?? "no service"}`;
  const notes = [...r.errors, ...r.unsure];
  return (
    <>
      <tr className={cx("align-top", r.errors.length > 0 && "bg-bad-soft/40")}>
        <td className="border-b border-line px-3 py-2">
          <input
            type="checkbox"
            checked={r.tick && canImport(r)}
            disabled={!canImport(r)}
            onChange={(e) => update(i, { tick: e.currentTarget.checked }, false)}
            aria-label={`Import row ${r.line}: ${label}`}
            className="size-4 accent-[var(--color-brand)]"
          />
        </td>
        <td className="border-b border-line px-3 py-2 text-muted">{r.line}</td>
        <td className="border-b border-line px-3 py-2">
          <div className="font-medium">{r.supplierName ?? <span className="text-bad">Missing</span>}</div>
          {r.matchedSupplier && r.matchedSupplier !== r.supplierName && <div className="text-[12px] text-muted">In the table as {r.matchedSupplier}</div>}
          {r.email && <div className="max-w-52 truncate text-[12px] text-muted" title={r.email}>{r.email}</div>}
          {r.phone && <div className="text-[12px] whitespace-nowrap text-muted">{r.phone}</div>}
        </td>
        <td className="border-b border-line px-3 py-2">
          <div>{r.serviceName ?? <span className="text-bad">Missing</span>}</div>
          {r.matchedService && r.matchedService !== r.serviceName && <div className="text-[12px] text-muted">Matches {r.matchedService}</div>}
          {r.description && <div className="line-clamp-2 max-w-72 text-[12px] text-muted" title={r.description}>{r.description}</div>}
        </td>
        <td className="border-b border-line px-3 py-2">{r.serviceType ?? <span className="text-muted">Not matched</span>}</td>
        <td className="border-b border-line px-3 py-2 whitespace-nowrap">{r.price == null ? <span className="text-muted">Not set</span> : money(r.price, r.currency ?? "GBP")}</td>
        <td className="border-b border-line px-3 py-2">{r.timeline ?? <span className="text-muted">—</span>}</td>
        <td className="border-b border-line px-3 py-2">
          {r.kind === "change" && (
            <ul className="space-y-0.5">{r.changes.map((c) => <li key={c.field}>{changeText(c)}</li>)}</ul>
          )}
          {r.kind !== "change" && r.changes.length > 0 && <ul className="space-y-0.5 text-[12px]">{r.changes.map((c) => <li key={c.field}>{changeText(c)}</li>)}</ul>}
          {notes.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-[12px]">
              {r.errors.map((e) => <li key={e} className="font-semibold text-bad">{e}</li>)}
              {r.unsure.map((u) => <li key={u} className="text-warn">Check: {u}</li>)}
            </ul>
          )}
        </td>
        <td className="border-b border-line px-3 py-2">
          <button type="button" aria-expanded={open} aria-controls={`edit-${i}`} onClick={() => setOpen((o) => !o)} className="text-sm font-semibold underline underline-offset-2">
            {open ? "Close" : "Edit"}
            <span className="sr-only"> row {r.line}</span>
          </button>
        </td>
      </tr>
      {open && (
        <tr id={`edit-${i}`}>
          <td colSpan={9} className="border-b border-line bg-tile px-3 py-3">
            <EditFields r={r} i={i} update={update} />
          </td>
        </tr>
      )}
    </>
  );
}

function EditFields({ r, i, update }: { r: EditRow; i: number; update: (i: number, p: Partial<EditRow>, edit?: boolean) => void }) {
  const p = `row-${i}`;
  const text = (k: "supplierName" | "email" | "phone" | "serviceName" | "timeline" | "description") => ({
    id: `${p}-${k}`,
    value: r[k] ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => update(i, { [k]: e.currentTarget.value }),
  });
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Field label="Supplier" htmlFor={`${p}-supplierName`}><Input {...text("supplierName")} maxLength={120} /></Field>
      <Field label="Email" htmlFor={`${p}-email`}><Input {...text("email")} type="email" maxLength={200} /></Field>
      <Field label="Phone" htmlFor={`${p}-phone`}><Input {...text("phone")} maxLength={40} /></Field>
      <Field label="Service" htmlFor={`${p}-serviceName`}><Input {...text("serviceName")} maxLength={200} /></Field>
      <Field label="Service type" htmlFor={`${p}-type`}>
        <Select id={`${p}-type`} value={r.serviceType ?? ""} onChange={(e) => update(i, { serviceType: e.currentTarget.value || null, typeSet: true })}>
          <option value="">Not matched</option>
          {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </Select>
      </Field>
      <Field label="Price" htmlFor={`${p}-price`} hint="Like 950 or £950">
        <Input id={`${p}-price`} inputMode="decimal" maxLength={40} value={r.priceText ?? (r.price == null ? "" : String(r.price))} onChange={(e) => update(i, { priceText: e.currentTarget.value })} />
      </Field>
      <Field label="Currency" htmlFor={`${p}-currency`}>
        <Select id={`${p}-currency`} value={r.currency ?? "GBP"} onChange={(e) => update(i, { currency: e.currentTarget.value })}>
          {[...new Set([r.currency ?? "GBP", ...CURRENCIES])].map((c) => <option key={c} value={c}>{c}</option>)}
        </Select>
      </Field>
      <Field label="Timeline" htmlFor={`${p}-timeline`}><Input {...text("timeline")} maxLength={120} /></Field>
      <div className="sm:col-span-2 lg:col-span-4">
        <Field label="Description" htmlFor={`${p}-description`}><Textarea {...text("description")} rows={2} maxLength={4000} /></Field>
      </div>
    </div>
  );
}
