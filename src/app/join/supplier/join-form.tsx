"use client";
import { useActionState } from "react";
import { Button, Field, Input, Notice } from "@/components/ui";
import { SERVICE_GROUPS } from "@/lib/procurement/domain";
import { joinAsSupplierAction, type JoinState } from "./actions";

// Services on the marketplace. "Other services" aren't offered to suppliers yet.
const GROUPS = SERVICE_GROUPS.filter((g) => !("note" in g));

export function JoinForm({ email, businessName }: { email?: string; businessName?: string }) {
  const [state, action, pending] = useActionState<JoinState, FormData>(joinAsSupplierAction, {});

  if (state.sent) {
    return (
      <Notice tone="good">
        Check your inbox. We sent a link to <b>{state.sent}</b>. Open it to finish your application. It works once and expires in an hour.
      </Notice>
    );
  }

  return (
    <form action={action} className="space-y-5">
      <Field label="Business name" htmlFor="businessName">
        <Input id="businessName" name="businessName" autoComplete="organization" required placeholder="e.g. Legal Supplier A Ltd" defaultValue={businessName} />
      </Field>
      <Field label="Contact email" htmlFor="email" hint="We'll email you a link to sign in. No password needed.">
        <Input id="email" name="email" type="email" autoComplete="email" required placeholder="supplier@example.com" defaultValue={email} />
      </Field>
      <fieldset className="space-y-3">
        <legend className="text-[13px] font-semibold">Service categories (pick all that apply)</legend>
        {GROUPS.map((g) => (
          <div key={g.name}>
            <p className="mb-1.5 text-[12.5px] text-muted">{g.name}</p>
            <div className="flex flex-wrap gap-1.5">
              {g.items.map((c) => (
                <label key={c} className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line px-3 py-1.5 text-[13px] has-checked:border-ink has-checked:bg-tile has-focus-visible:outline-2 has-focus-visible:outline-focus">
                  <input type="checkbox" name="categories" value={c} className="accent-current" />
                  {c}
                </label>
              ))}
            </div>
          </div>
        ))}
      </fieldset>
      {state.error && <Notice tone="bad">{state.error}</Notice>}
      <Button type="submit" variant="brand" className="w-full" disabled={pending}>
        {pending ? "Sending…" : "Apply to join"}
      </Button>
    </form>
  );
}
