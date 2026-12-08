"use client";
import { useActionState } from "react";
import { Button, Field, Input, Notice } from "@/components/ui";
import { sendMagicLink, type LoginState } from "./actions";

export function LoginForm({ next, isNew }: { next?: string; isNew?: boolean }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(sendMagicLink, {});

  if (state.sent) {
    return (
      <Notice tone="good">
        Check your inbox. We sent a sign-in link to <b>{state.sent}</b>. It works once and expires in an hour.
      </Notice>
    );
  }

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label="Work email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" required placeholder="you@yourbusiness.co.uk" />
      </Field>
      <Field label="Business name" htmlFor="business" hint={isNew ? "Or the name you trade under." : "Only needed the first time you sign in."}>
        <Input id="business" name="business" autoComplete="organization" placeholder={isNew ? "e.g. Northside Florist" : "Optional"} required={isNew} />
      </Field>
      {state.error && <Notice tone="bad">{state.error}</Notice>}
      <Button type="submit" variant="brand" className="w-full" disabled={pending}>
        {pending ? "Sending…" : "Email me a sign-in link"}
      </Button>
    </form>
  );
}
