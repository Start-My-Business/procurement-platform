"use client";
import { useActionState } from "react";
import { Button, Field, Input, Notice } from "@/components/ui";
import { sendMagicLink, type LoginState } from "./actions";

/** order: the one step before ordering through SMB (P3-28): just where to send updates. */
export function LoginForm({ next, isNew, order }: { next?: string; isNew?: boolean; order?: boolean }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(sendMagicLink, {});

  if (state.sent) {
    return (
      <Notice tone="good">
        {order ? (
          <>
            Check your inbox. We sent a link to <b>{state.sent}</b>. Open it to confirm your email and you’ll come straight back to your order, with
            your audit and roadmap. It works once and expires in an hour.
          </>
        ) : (
          <>
            Check your inbox. We sent a sign-in link to <b>{state.sent}</b>. It works once and expires in an hour.
          </>
        )}
      </Notice>
    );
  }

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label={order ? "Email for updates about the job" : "Work email"} htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" required placeholder="you@yourbusiness.co.uk" />
      </Field>
      <Field label="Business name" htmlFor="business" hint={isNew || order ? "Or the name you trade under." : "Only needed the first time you sign in."}>
        <Input id="business" name="business" autoComplete="organization" placeholder={isNew || order ? "e.g. Northside Florist" : "Optional"} required={isNew || order} />
      </Field>
      {state.error && <Notice tone="bad">{state.error}</Notice>}
      <Button type="submit" variant="brand" className="w-full" disabled={pending}>
        {pending ? "Sending…" : order ? "Continue to order" : "Email me a sign-in link"}
      </Button>
    </form>
  );
}
