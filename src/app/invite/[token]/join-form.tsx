"use client";
import { useActionState } from "react";
import { SubmitButton } from "@/components/action-form";
import { Field, Input, Notice } from "@/components/ui";
import { joinAction, type JoinState } from "./actions";

export function JoinForm({ token, business }: { token: string; business: string }) {
  const [state, action, pending] = useActionState<JoinState, FormData>(joinAction, {});
  if (state.sent) {
    return (
      <div role="status">
        <Notice tone="good">
          We&apos;ve emailed a sign-in link to <b>{state.sent}</b>. Open it on this device to finish joining. Your health check will be waiting.
        </Notice>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-3" aria-busy={pending}>
      <input type="hidden" name="token" value={token} />
      <Field label="Email" htmlFor="join-email">
        <Input id="join-email" name="email" type="email" autoComplete="email" required />
      </Field>
      <Field label="Business name" htmlFor="join-business">
        <Input id="join-business" name="business" defaultValue={business} autoComplete="organization" required />
      </Field>
      <SubmitButton pendingLabel="Joining…">Join Start My Business, free</SubmitButton>
      {state.error && (
        <div role="alert">
          <Notice tone="bad">{state.error}</Notice>
        </div>
      )}
    </form>
  );
}
