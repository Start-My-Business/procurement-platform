"use client";
// A supplier's price field that shows what the customer will see once the SMB fee is added.
import { useState } from "react";
import { gbp, withMarkup } from "@/lib/procurement/domain";
import { Field, Input } from "./ui";

export function PriceWithFee({
  id,
  name,
  label,
  markupPct,
  defaultValue,
  required,
  hint,
}: {
  id: string;
  name: string;
  label: string;
  markupPct: number;
  defaultValue?: number | null;
  required?: boolean;
  hint?: string;
}) {
  const [value, setValue] = useState(defaultValue != null ? String(defaultValue) : "");
  const n = Number(value);
  return (
    <Field label={label} htmlFor={id} hint={hint}>
      <Input id={id} name={name} type="number" min={1} step="0.01" inputMode="decimal" required={required} value={value} onChange={(e) => setValue(e.target.value)} aria-describedby={`${id}-fee`} />
      <p id={`${id}-fee`} aria-live="polite" className="mt-1 text-[12.5px] text-muted">
        {n > 0 ? `Customer sees ${gbp(withMarkup(n, markupPct))} (your price plus the ${markupPct}% SMB fee).` : `The ${markupPct}% SMB fee is added to your price for the customer.`}
      </p>
    </Field>
  );
}
