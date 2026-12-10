"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/action-form";
import { Field, Input, Notice } from "@/components/ui";
import { acceptSignedOutAction, type AcceptState } from "./actions";

export function AcceptForm({ token, email }: { token: string; email: string }) {
  const [state, action, pending] = useActionState<AcceptState, FormData>(acceptSignedOutAction, {});
  if (state.sent) {
    return (
      <div role="status">
        <Notice tone="good">
          We&apos;ve emailed a sign-in link to <b>{state.sent}</b>. Open it to finish joining.
        </Notice>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-3" aria-busy={pending}>
      <input type="hidden" name="token" value={token} />
      <Field label="Email" htmlFor="acc-email" hint="The address the invitation was sent to.">
        <Input id="acc-email" name="email" type="email" autoComplete="email" defaultValue={email} required />
      </Field>
      <SubmitButton pendingLabel="Sending…">Accept the invitation</SubmitButton>
      {state.error && (
        <div role="alert">
          <Notice tone="bad">{state.error}</Notice>
        </div>
      )}
    </form>
  );
}
