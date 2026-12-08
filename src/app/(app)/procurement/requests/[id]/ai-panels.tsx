"use client";
// The two Claude helpers on the quotes. Both work without Claude: the quote explanation falls
// back to the scores, and the terms comparison falls back to the side-by-side list on the page.
import { useState, useTransition } from "react";
import { Button, Notice } from "@/components/ui";
import type { TermsComparison } from "@/lib/ai";
import { compareTermsAction, explainQuotesAction } from "../../actions";

export function ExplainQuotes({ requestId }: { requestId: string }) {
  const [text, setText] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ask = () =>
    start(async () => {
      const res = await explainQuotesAction(requestId);
      if ("error" in res) {
        setText(null);
        setNote(res.error);
      } else {
        setText(res.value);
        setNote(res.note);
      }
    });
  return (
    <div className="space-y-2">
      <Button variant="secondary" size="sm" onClick={ask} disabled={pending}>{pending ? "Thinking…" : "Ask Claude which to pick"}</Button>
      <div aria-live="polite" className="space-y-2">
        {text && <p className="rounded-xl bg-brand-soft px-4 py-3 text-sm text-ink">{text}</p>}
        {note && <p className="text-[12.5px] text-muted">{note}</p>}
      </div>
    </div>
  );
}

export function CompareTerms({ requestId }: { requestId: string }) {
  const [result, setResult] = useState<TermsComparison | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ask = () =>
    start(async () => {
      const res = await compareTermsAction(requestId);
      if (res === null) {
        setResult(null);
        setMessage("Claude isn’t connected, so use the side-by-side list above to compare the terms.");
      } else if ("error" in res) {
        setResult(null);
        setMessage(res.error);
      } else {
        setResult(res.value);
        setMessage(res.note);
      }
    });
  return (
    <div className="space-y-2">
      <Button variant="secondary" size="sm" onClick={ask} disabled={pending}>{pending ? "Reading the terms…" : "Compare terms with Claude"}</Button>
      <div aria-live="polite" className="space-y-2">
        {result && (
          <div className="space-y-2 rounded-xl bg-brand-soft px-4 py-3 text-sm text-ink">
            <p>{result.summary}</p>
            {result.mostFavourable && <p><b>Most favourable to you:</b> {result.mostFavourable}</p>}
            {result.points.map((p) => (
              <div key={p.supplierName}>
                <b>{p.supplierName}</b>
                <ul className="list-disc pl-5">{p.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
              </div>
            ))}
            <p className="text-[12.5px] text-muted">This isn’t legal advice. Check anything important with a solicitor.</p>
          </div>
        )}
        {message && <Notice tone="neutral">{message}</Notice>}
      </div>
    </div>
  );
}
