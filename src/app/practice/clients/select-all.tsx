"use client";
// Ticks or clears every client in the list. Each row still has its own checkbox.
import type { ChangeEvent } from "react";

export function SelectAll() {
  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const form = e.currentTarget.form;
    form?.querySelectorAll<HTMLInputElement>('input[name="ids"]').forEach((b) => (b.checked = e.currentTarget.checked));
  };
  return <input type="checkbox" aria-label="Select every client shown" onChange={onChange} className="size-4 accent-[var(--char)]" />;
}
