"use client";
// A table cell that can be edited in place. Select it (or tab to it and press Enter) to edit.
// Enter saves (Ctrl+Enter in a long text box), Escape cancels, and leaving a changed field
// saves it. While saving it says so; an error keeps the editor open with what was typed.
// The server re-renders the row after a save, so the cell shows the stored value.
import { useEffect, useId, useRef, useState, useTransition, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "./ui";

export type CellAction = (id: string, field: string, value: string) => Promise<{ error?: string }>;

type Props = {
  id: string;
  field: string;
  /** What the cell is, for screen readers: "Price for Rankwise: SEO". */
  label: string;
  /** The value as it goes into the editor. */
  value: string;
  /** What the cell shows when it isn't being edited. */
  children: ReactNode;
  kind?: "text" | "textarea" | "select";
  options?: { value: string; label: string }[];
  inputMode?: "decimal" | "email" | "tel" | "text";
  action: CellAction;
  /** Full text shown on hover and keyboard focus, for long values shown cut short. */
  preview?: string | null;
  className?: string;
};

const editorClass = "w-full min-w-28 rounded-lg border border-ink bg-bg px-2 py-1 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-focus";

export function InlineEdit({ id, field, label, value, children, kind = "text", options, inputMode, action, preview, className }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const editor = useRef<HTMLInputElement & HTMLTextAreaElement & HTMLSelectElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  // Set while the editor is closing, so the blur that follows Escape doesn't save.
  const closing = useRef(false);
  const errorId = useId();
  const tipId = useId();

  useEffect(() => {
    if (editing) {
      editor.current?.focus();
      if (kind !== "select") editor.current?.select();
    }
  }, [editing, kind]);

  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), 2500);
    return () => clearTimeout(t);
  }, [saved]);

  const open = () => {
    closing.current = false;
    setDraft(value);
    setError(null);
    setEditing(true);
  };
  const close = () => {
    closing.current = true;
    setEditing(false);
    setError(null);
    requestAnimationFrame(() => opener.current?.focus());
  };
  const save = (next = draft) => {
    if (pending || closing.current) return;
    if (next === value) return close();
    start(async () => {
      const r = await action(id, field, next);
      if (r.error) {
        setError(r.error);
        requestAnimationFrame(() => editor.current?.focus());
      } else {
        setSaved(true);
        close();
      }
    });
  };
  const edit = (v: string) => {
    setDraft(v);
    setError(null);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "Enter" && (kind !== "textarea" || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      save();
    }
  };
  // Leaving the field saves a change; leaving it unchanged just closes it.
  const onBlur = () => {
    if (!closing.current && !pending && !error) save();
  };

  const common = {
    ref: editor,
    "aria-label": label,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? errorId : undefined,
    disabled: pending,
    onKeyDown: onKey,
    onBlur,
    className: editorClass,
  };

  return (
    <div className={cx("relative", className)}>
      {editing ? (
        kind === "select" ? (
          <select
            {...common}
            value={draft}
            onChange={(e) => {
              edit(e.target.value);
              save(e.target.value);
            }}
          >
            {options?.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        ) : kind === "textarea" ? (
          <textarea {...common} rows={4} value={draft} onChange={(e) => edit(e.target.value)} className={cx(editorClass, "min-w-56")} />
        ) : (
          <input {...common} type="text" inputMode={inputMode} value={draft} onChange={(e) => edit(e.target.value)} />
        )
      ) : (
        <button
          ref={opener}
          type="button"
          onClick={open}
          aria-label={`Edit ${label}`}
          aria-describedby={preview ? tipId : undefined}
          className="group -mx-1.5 -my-1 block w-[calc(100%+0.75rem)] rounded-md px-1.5 py-1 text-left hover:bg-tile focus-visible:bg-tile focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
        >
          {children}
          {preview && (
            <span
              id={tipId}
              role="tooltip"
              className="pointer-events-none invisible absolute top-full left-0 z-20 mt-1 w-80 max-w-[80vw] rounded-lg border border-line bg-bg p-3 text-[13px] whitespace-pre-line text-ink shadow-lg group-hover:visible group-focus-visible:visible"
            >
              {preview}
            </span>
          )}
        </button>
      )}
      <span aria-live="polite" className="block text-[12px]">
        {pending ? <span className="text-muted">Saving…</span> : saved ? <span className="text-good">Saved</span> : null}
      </span>
      {error && (
        <span id={errorId} role="alert" className="block text-[12px] text-bad">
          {error}
        </span>
      )}
    </div>
  );
}
