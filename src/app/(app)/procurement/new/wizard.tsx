"use client";
import { useState, useTransition } from "react";
import { Badge, Button, ButtonLink, Card, Field, Input, Notice, Textarea, cx } from "@/components/ui";
import type { DraftScope } from "@/lib/ai";
import {
  CRITERIA,
  DEFAULT_WEIGHTS,
  REGULATED,
  SERVICE_GROUPS,
  addDays,
  gbp,
  isUnchanged,
  rfqMessage,
  scopeDiff,
  today,
  type Match,
  type PackageOffer,
  type Supplier,
} from "@/lib/procurement/domain";
import { createRequestAction, draftScopeAction, listPackagesAction, matchSuppliersAction, type Brief } from "../actions";

const toLines = (t: string) => t.split("\n").map((s) => s.replace(/^[-•*]\s*/, "").trim()).filter(Boolean);
const STEPS = ["Describe the need", "Check the scope", "Invite suppliers"];
const LIST_FIELDS = [
  ["deliverables", "What the supplier delivers", 6],
  ["acceptance", "How you’ll know it’s done", 3],
  ["assumptions", "Assumptions", 3],
] as const;
type ListKey = (typeof LIST_FIELDS)[number][0];

/** Started from a health audit finding: the brief is filled in and the request is linked to it. */
/** Started from a health audit finding, a startup roadmap stage or a concierge task: details filled in, and the request linked back. */
export type FromFinding = { findingId: string | null; roadmap?: string | null; concierge?: string | null; source?: "audit" | "roadmap" | "concierge"; title: string; brief: Brief; packages: PackageOffer[] | null };

export function NewRequestWizard({ fromFinding }: { fromFinding?: FromFinding } = {}) {
  const [step, setStep] = useState(1);
  const [brief, setBrief] = useState<Brief>(fromFinding?.brief ?? { category: "", need: "", budget: "", neededBy: "" });
  const [packages, setPackages] = useState<PackageOffer[] | null>(fromFinding?.packages ?? null);
  const findingId = fromFinding?.findingId ?? null;
  const roadmap = fromFinding?.roadmap ?? null;
  const concierge = fromFinding?.concierge ?? null;
  const back = findingId
    ? `?finding=${encodeURIComponent(findingId)}`
    : roadmap
      ? `?roadmap=${encodeURIComponent(roadmap)}`
      : concierge
        ? `?concierge=${encodeURIComponent(concierge)}`
        : "";
  const [base, setBase] = useState<PackageOffer | null>(null);
  const [scope, setScope] = useState<DraftScope | null>(null);
  // The list fields are edited as text (one item per line) and turned into lists when used.
  const [listText, setListText] = useState<Record<ListKey, string>>({ deliverables: "", acceptance: "", assumptions: "" });
  const [unchanged, setUnchanged] = useState(false);
  const [matches, setMatches] = useState<Match[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [picks, setPicks] = useState<Record<string, boolean>>({});
  const [deadline, setDeadline] = useState(addDays(today(), 5));
  const [message, setMessage] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const go = (n: number) => {
    setNote(null);
    setError(null);
    setStep(n);
    window.scrollTo(0, 0);
  };

  const pickCategory = (category: string) => {
    setBrief({ ...brief, category });
    setPackages(null);
    start(async () => setPackages(await listPackagesAction(category)));
  };

  const loadScope = (s: DraftScope) => {
    setScope(s);
    setListText({ deliverables: s.deliverables.join("\n"), acceptance: s.acceptance.join("\n"), assumptions: s.assumptions.join("\n") });
  };
  const currentScope = (): DraftScope | null =>
    scope && { ...scope, deliverables: toLines(listText.deliverables), acceptance: toLines(listText.acceptance), assumptions: toLines(listText.assumptions) };

  const draft = () =>
    start(async () => {
      setError(null);
      const res = await draftScopeAction(brief);
      if ("error" in res) return setError(res.error);
      setBase(null);
      loadScope(res.value);
      go(2);
      setNote(res.note);
    });

  const customise = (p: PackageOffer) => {
    setBase(p);
    setUnchanged(false);
    if (brief.need.trim().length < 12) setBrief({ ...brief, need: `Customised from the standard package “${p.name}”. ${p.summary}`.trim() });
    loadScope({ title: p.name, summary: p.summary, deliverables: p.deliverables, acceptance: p.acceptance, assumptions: [], questions: [], weights: DEFAULT_WEIGHTS });
    go(2);
  };

  const findSuppliers = (force = false) => {
    const s = currentScope();
    if (!s) return;
    if (base && !force && isUnchanged(scopeDiff(base, s))) {
      setUnchanged(true);
      window.scrollTo(0, 0);
      return;
    }
    setUnchanged(false);
    start(async () => {
      setError(null);
      const res = await matchSuppliersAction(brief, s);
      if ("error" in res) return setError(res.error);
      setScope(s);
      setMatches(res.value);
      setSuppliers(res.suppliers);
      setPicks(Object.fromEntries(res.value.slice(0, 3).map((m) => [m.supplierId, true])));
      setMessage(rfqMessage(s.title));
      go(3);
      setNote(res.note);
    });
  };

  const send = () =>
    start(async () => {
      if (!scope) return;
      setError(null);
      const invites = matches.filter((m) => picks[m.supplierId]).map((m) => ({ supplierId: m.supplierId, fit: m.fit, reason: m.reason }));
      const res = await createRequestAction({ brief, scope, packageId: base?.id ?? null, invites, quoteDeadline: deadline, message, findingId, roadmap, concierge });
      if (res?.error) setError(res.error);
    });

  const picked = Object.values(picks).filter(Boolean).length;

  return (
    <div className="space-y-6">
      <ol className="flex flex-wrap gap-2 text-sm" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li
            key={s}
            aria-current={step === i + 1 ? "step" : undefined}
            className={cx("rounded-full px-3 py-1", step === i + 1 ? "bg-char font-semibold text-bg" : step > i + 1 ? "bg-good-soft text-good" : "bg-tile text-muted")}
          >
            {i + 1}. {s}
          </li>
        ))}
      </ol>

      {fromFinding && (
        <Notice tone="brand">
          {fromFinding.source === "roadmap" ? "From your startup roadmap" : fromFinding.source === "concierge" ? "From your concierge plan" : "From your health audit"}: <b>{fromFinding.title}</b>. We’ve filled in the details; check them before you continue.
        </Notice>
      )}
      {note && <Notice>{note}</Notice>}
      {error && (
        <div role="alert">
          <Notice tone="bad">{error}</Notice>
        </div>
      )}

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
                      <label
                        key={c}
                        className={cx(
                          "cursor-pointer rounded-full border px-3 py-1.5 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus",
                          brief.category === c ? "border-char bg-char text-bg" : "border-line hover:bg-tile"
                        )}
                      >
                        <input type="radio" name="category" value={c} className="sr-only" checked={brief.category === c} onChange={() => pickCategory(c)} />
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

          {brief.category && (
            <section aria-label="Standard scopes" aria-busy={packages === null} className="space-y-3">
              {packages === null ? (
                <p className="text-sm text-muted">Looking for standard scopes…</p>
              ) : packages.length === 0 ? (
                <p className="text-sm text-muted">No standard scope for {brief.category}, so describe what you need and suppliers will quote.</p>
              ) : (
                <>
                  <h2 className="text-[15px] font-semibold">Standard scopes with a pre-agreed price</h2>
                  {packages.map((p) => (
                    <div key={p.id} className="rounded-xl border border-line p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 className="font-semibold">{p.name}</h3>
                          <p className="text-[13px] text-muted">{p.summary}</p>
                        </div>
                        <div className="text-right">
                          <div className="text-lg font-semibold">{gbp(p.price)}</div>
                          {p.sample && <Badge tone="warn">Sample price</Badge>}
                        </div>
                      </div>
                      <details className="mt-2 text-sm">
                        <summary className="cursor-pointer">What’s included · ready in about {p.turnaroundDays} day{p.turnaroundDays === 1 ? "" : "s"}</summary>
                        <ul className="mt-2 list-disc space-y-0.5 pl-5">{p.deliverables.map((d) => <li key={d}>{d}</li>)}</ul>
                        {p.acceptance.length > 0 && <p className="mt-2 text-[13px] text-muted">Done when: {p.acceptance.join("; ")}</p>}
                      </details>
                      <div className="mt-3 flex flex-wrap items-center gap-2.5">
                        <ButtonLink href={`/procurement/new/order/${p.id}${back}`}>Order for {gbp(p.price)}</ButtonLink>
                        <Button variant="secondary" onClick={() => customise(p)}>Customise scope</Button>
                        <span className="text-[13px] text-muted">Delivered by {p.supplierName}</span>
                      </div>
                    </div>
                  ))}
                  <p className="text-[13px] text-muted">Or describe something different below and we’ll draft a custom scope for suppliers to quote.</p>
                </>
              )}
            </section>
          )}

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
          <Button onClick={draft} disabled={pending}>{pending ? "Working…" : "Draft the scope"}</Button>
        </Card>
      )}

      {step === 2 && scope && (
        <Card className="space-y-5 p-6">
          <div>
            <h2 className="text-lg font-semibold">{base ? "Customise the scope" : "Check the scope"}</h2>
            <p className="text-sm text-muted">Suppliers price exactly what’s here, so make sure it’s right.</p>
          </div>
          {unchanged && base ? (
            <div role="status" className="space-y-2.5 rounded-xl bg-good-soft p-4 text-sm">
              <p>Nothing has changed from the standard scope, so you can order it now at {gbp(base.price)}.</p>
              <div className="flex flex-wrap gap-2.5">
                <ButtonLink href={`/procurement/new/order/${base.id}`}>Order at {gbp(base.price)}</ButtonLink>
                <Button variant="secondary" onClick={() => findSuppliers(true)} disabled={pending}>Get quotes anyway</Button>
              </div>
            </div>
          ) : (
            base && (
              <Notice tone="neutral">
                You’re starting from the standard {base.name} scope ({gbp(base.price)}). Once you change it, it becomes a custom scope: approved suppliers read it and quote.
              </Notice>
            )
          )}
          <Field label="Title" htmlFor="title">
            <Input id="title" value={scope.title} onChange={(e) => setScope({ ...scope, title: e.target.value })} />
          </Field>
          <Field label="Summary" htmlFor="summary">
            <Textarea id="summary" rows={3} value={scope.summary} onChange={(e) => setScope({ ...scope, summary: e.target.value })} />
          </Field>
          {LIST_FIELDS.map(([k, label, rows]) => (
            <Field key={k} htmlFor={k} label={label} hint="One per line">
              <Textarea id={k} rows={rows} value={listText[k]} onChange={(e) => setListText({ ...listText, [k]: e.target.value })} />
            </Field>
          ))}
          {scope.questions.length > 0 && (
            <Notice tone="neutral">
              <b>Worth clarifying before you send:</b>
              <ul className="mt-1 list-disc pl-5">{scope.questions.map((q) => <li key={q}>{q}</li>)}</ul>
            </Notice>
          )}
          <fieldset>
            <legend className="mb-2 text-[13px] font-semibold">What matters most when choosing? Quotes are scored on these.</legend>
            <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {CRITERIA.map(([k, label]) => (
                <div key={k}>
                  <label htmlFor={`w-${k}`} className="flex justify-between text-sm">
                    <span>{label}</span>
                    <output htmlFor={`w-${k}`} className="font-semibold">{scope.weights[k]}</output>
                  </label>
                  <input
                    id={`w-${k}`}
                    type="range"
                    min={0}
                    max={60}
                    step={5}
                    value={scope.weights[k]}
                    onChange={(e) => setScope({ ...scope, weights: { ...scope.weights, [k]: Number(e.target.value) } })}
                    className="w-full accent-[var(--char)]"
                  />
                </div>
              ))}
            </div>
          </fieldset>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => { setUnchanged(false); go(1); }}>Back</Button>
            <Button onClick={() => findSuppliers()} disabled={pending}>{pending ? "Finding suppliers…" : "Find suppliers"}</Button>
          </div>
        </Card>
      )}

      {step === 3 && scope && (
        <Card className="space-y-5 p-6">
          <div>
            <h2 className="text-lg font-semibold">Choose who to ask</h2>
            <p className="text-sm text-muted">Matched from your approved supplier list. We suggest asking three.</p>
          </div>
          {matches.length === 0 ? (
            <Notice>No approved suppliers cover {brief.category} yet. Ask the SMB team to add one.</Notice>
          ) : (
            <fieldset className="space-y-2">
              <legend className="sr-only">Suppliers to ask for a quote</legend>
              {matches.map((m) => {
                const s = suppliers.find((x) => x.id === m.supplierId);
                return (
                  <label
                    key={m.supplierId}
                    className={cx("flex cursor-pointer gap-3 rounded-xl border p-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus", picks[m.supplierId] ? "border-char" : "border-line")}
                  >
                    <input type="checkbox" className="mt-1 size-4 accent-[var(--char)]" checked={!!picks[m.supplierId]} onChange={(e) => setPicks({ ...picks, [m.supplierId]: e.target.checked })} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <b>{s?.name}</b>
                        <Badge tone="good">{m.fit}% fit</Badge>
                        {s?.regulatedBy && <Badge>{s.regulatedBy}</Badge>}
                      </div>
                      <p className="text-sm text-muted">{m.reason}</p>
                      <p className="text-[12.5px] text-muted">
                        Quality {s?.quality != null ? s.quality.toFixed(1) : "new"} · On time {s?.onTimePct != null ? `${s.onTimePct}%` : "—"} · {s?.jobs ?? 0} jobs
                        {s?.priceBand ? ` · ${s.priceBand}` : ""}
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
            <Button variant="secondary" onClick={() => go(2)}>Back</Button>
            <Button variant="brand" onClick={send} disabled={pending || picked === 0}>
              {pending ? "Sending…" : `Send to ${picked} supplier${picked === 1 ? "" : "s"}`}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
