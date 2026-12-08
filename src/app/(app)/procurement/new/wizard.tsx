"use client";
import { useState, useTransition } from "react";
import { Badge, Button, Card, Field, Input, Notice, Textarea, cx } from "@/components/ui";
import type { DraftScope } from "@/lib/ai";
import { CRITERIA, REGULATED, SERVICE_GROUPS, addDays, rfqMessage, today, type Match, type Supplier } from "@/lib/procurement/domain";
import { createRequestAction, draftScopeAction, matchSuppliersAction, type Brief } from "../actions";

const toLines = (t: string) => t.split("\n").map((s) => s.replace(/^[-•*]\s*/, "").trim()).filter(Boolean);
const STEPS = ["Describe the need", "Check the scope", "Invite suppliers"];

export function NewRequestWizard() {
  const [step, setStep] = useState(1);
  const [brief, setBrief] = useState<Brief>({ category: "", need: "", budget: "", neededBy: "" });
  const [scope, setScope] = useState<DraftScope | null>(null);
  const [matches, setMatches] = useState<Match[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [picks, setPicks] = useState<Record<string, boolean>>({});
  const [deadline, setDeadline] = useState(addDays(today(), 5));
  const [message, setMessage] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const draft = () =>
    start(async () => {
      setError(null);
      const res = await draftScopeAction(brief);
      if ("error" in res) return setError(res.error);
      setScope(res.value);
      setNote(res.note);
      setStep(2);
    });

  const findSuppliers = () =>
    start(async () => {
      if (!scope) return;
      setError(null);
      const res = await matchSuppliersAction(brief, scope);
      if ("error" in res) return setError(res.error);
      setMatches(res.value);
      setSuppliers(res.suppliers);
      setPicks(Object.fromEntries(res.value.slice(0, 3).map((m) => [m.supplierId, true])));
      setMessage(rfqMessage(scope.title));
      setNote(res.note);
      setStep(3);
    });

  const send = () =>
    start(async () => {
      if (!scope) return;
      setError(null);
      const invites = matches.filter((m) => picks[m.supplierId]).map((m) => ({ supplierId: m.supplierId, fit: m.fit, reason: m.reason }));
      const res = await createRequestAction({ brief, scope, invites, quoteDeadline: deadline, message });
      if (res?.error) setError(res.error);
    });

  return (
    <div className="space-y-6">
      <ol className="flex flex-wrap gap-2 text-sm">
        {STEPS.map((s, i) => (
          <li key={s} className={cx("rounded-full px-3 py-1", step === i + 1 ? "bg-char font-semibold text-bg" : step > i + 1 ? "bg-good-soft text-good" : "bg-tile text-muted")}>
            {i + 1}. {s}
          </li>
        ))}
      </ol>

      {note && <Notice>{note}</Notice>}
      {error && <Notice tone="bad">{error}</Notice>}

      {step === 1 && (
        <Card className="space-y-5 p-6">
          <fieldset>
            <legend className="mb-2 text-[13px] font-semibold">What do you need?</legend>
            <div className="space-y-3">
              {SERVICE_GROUPS.map((g) => (
                <div key={g.name}>
                  <div className="mb-1.5 text-[12.5px] text-muted">
                    {g.name} {"note" in g && <span>· {g.note}</span>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {g.items.map((c) => (
                      <label key={c} className={cx("cursor-pointer rounded-full border px-3 py-1.5 text-sm", brief.category === c ? "border-char bg-char text-bg" : "border-line hover:bg-tile")}>
                        <input type="radio" name="category" value={c} className="sr-only" checked={brief.category === c} onChange={() => setBrief({ ...brief, category: c })} />
                        {c}
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            {brief.category && REGULATED[brief.category] && (
              <p className="mt-3 text-[13px] text-muted">Only regulated suppliers are invited for this: {REGULATED[brief.category]}.</p>
            )}
          </fieldset>
          <Field label="Describe it in your own words" htmlFor="need" hint="What you need, why, and anything a supplier should know.">
            <Textarea id="need" rows={5} value={brief.need} onChange={(e) => setBrief({ ...brief, need: e.target.value })} placeholder="e.g. We need a 5-page website with online booking for our salon…" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Budget (£)" htmlFor="budget" hint="Optional">
              <Input id="budget" type="number" min={0} inputMode="numeric" value={brief.budget} onChange={(e) => setBrief({ ...brief, budget: e.target.value })} />
            </Field>
            <Field label="Needed by" htmlFor="neededBy" hint="Optional">
              <Input id="neededBy" type="date" min={today()} value={brief.neededBy} onChange={(e) => setBrief({ ...brief, neededBy: e.target.value })} />
            </Field>
          </div>
          <Button onClick={draft} disabled={pending}>{pending ? "Drafting the scope…" : "Draft the scope"}</Button>
        </Card>
      )}

      {step === 2 && scope && (
        <Card className="space-y-5 p-6">
          <Field label="Title" htmlFor="title">
            <Input id="title" value={scope.title} onChange={(e) => setScope({ ...scope, title: e.target.value })} />
          </Field>
          <Field label="Summary" htmlFor="summary">
            <Textarea id="summary" rows={3} value={scope.summary} onChange={(e) => setScope({ ...scope, summary: e.target.value })} />
          </Field>
          {(["deliverables", "acceptance", "assumptions"] as const).map((k) => (
            <Field
              key={k}
              htmlFor={k}
              label={k === "deliverables" ? "What the supplier delivers" : k === "acceptance" ? "How you’ll know it’s done" : "Assumptions"}
              hint="One per line"
            >
              <Textarea id={k} rows={k === "deliverables" ? 6 : 3} defaultValue={scope[k].join("\n")} onBlur={(e) => setScope({ ...scope, [k]: toLines(e.target.value) })} />
            </Field>
          ))}
          {scope.questions.length > 0 && (
            <Notice tone="neutral">
              <b>Worth clarifying before you send:</b>
              <ul className="mt-1 list-disc pl-5">{scope.questions.map((q) => <li key={q}>{q}</li>)}</ul>
            </Notice>
          )}
          <fieldset>
            <legend className="mb-2 text-[13px] font-semibold">What matters most when choosing? (quotes are scored on these)</legend>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {CRITERIA.map(([k, label]) => (
                <Field key={k} label={label} htmlFor={`w-${k}`}>
                  <Input id={`w-${k}`} type="number" min={0} max={100} value={scope.weights[k]} onChange={(e) => setScope({ ...scope, weights: { ...scope.weights, [k]: Number(e.target.value) } })} />
                </Field>
              ))}
            </div>
          </fieldset>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => { setNote(null); setStep(1); }}>Back</Button>
            <Button onClick={findSuppliers} disabled={pending}>{pending ? "Finding suppliers…" : "Find suppliers"}</Button>
          </div>
        </Card>
      )}

      {step === 3 && scope && (
        <Card className="space-y-5 p-6">
          {matches.length === 0 ? (
            <Notice>No approved suppliers cover {brief.category} yet. Ask the SMB team to add one.</Notice>
          ) : (
            <fieldset className="space-y-2">
              <legend className="mb-2 text-[13px] font-semibold">Pick who to invite</legend>
              {matches.map((m) => {
                const s = suppliers.find((x) => x.id === m.supplierId);
                return (
                  <label key={m.supplierId} className={cx("flex cursor-pointer gap-3 rounded-xl border p-3", picks[m.supplierId] ? "border-char" : "border-line")}>
                    <input type="checkbox" className="mt-1 size-4 accent-[var(--char)]" checked={!!picks[m.supplierId]} onChange={(e) => setPicks({ ...picks, [m.supplierId]: e.target.checked })} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <b>{s?.name}</b>
                        <Badge tone="good">{m.fit}% fit</Badge>
                        {s?.regulatedBy && <Badge>{s.regulatedBy}</Badge>}
                      </div>
                      <p className="text-sm text-muted">{m.reason}</p>
                      <p className="text-[12.5px] text-muted">
                        Quality {s?.quality ?? "—"} · On time {s?.onTimePct ?? "—"}% · {s?.jobs} jobs · {s?.priceBand}
                      </p>
                    </div>
                  </label>
                );
              })}
            </fieldset>
          )}
          <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
            <Field label="Quotes due by" htmlFor="deadline">
              <Input id="deadline" type="date" min={today()} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
            </Field>
            <Field label="Message to suppliers" htmlFor="msg">
              <Textarea id="msg" rows={5} value={message} onChange={(e) => setMessage(e.target.value)} />
            </Field>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => { setNote(null); setStep(2); }}>Back</Button>
            <Button variant="brand" onClick={send} disabled={pending || !Object.values(picks).some(Boolean)}>
              {pending ? "Sending…" : `Send to ${Object.values(picks).filter(Boolean).length} supplier(s)`}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
