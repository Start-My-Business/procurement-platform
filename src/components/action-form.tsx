"use client";
// A form that calls a Server Action and shows its result (an error, or a confirmation) under
// the fields. Works without JavaScript too: the form posts and the page re-renders.
//
// With JavaScript, submit through a transition instead of React's form action, because React
// clears a form after its action runs, even when the action returned an error, and people
// would lose what they typed or ticked. The form is cleared only after a success.
import { createContext, startTransition, useActionState, useContext, useEffect, useRef, type ChangeEvent, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Button, Input, Notice } from "./ui";

export type FormState = { error?: string; ok?: string };
export type FormAction = (prev: FormState, form: FormData) => Promise<FormState>;

export function ActionForm({ action, children, className }: { action: FormAction; children: ReactNode; className?: string }) {
  const [state, formAction, pending] = useActionState(action, {});
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
    // Include the button that was pressed (for example name="decision" value="approve").
    const data = new FormData(e.currentTarget, submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement ? submitter : null);
    startTransition(() => formAction(data));
  };

  return (
    <form ref={ref} action={formAction} onSubmit={onSubmit} className={className} aria-busy={pending}>
      <Pending pending={pending}>{children}</Pending>
      {state.error && (
        <div role="alert" className="mt-3">
          <Notice tone="bad">{state.error}</Notice>
        </div>
      )}
      {state.ok && (
        <div role="status" className="mt-3">
          <Notice tone="good">{state.ok}</Notice>
        </div>
      )}
    </form>
  );
}

/** Files larger than this are refused in the browser, before they're sent. The action checks again. */
export const MAX_UPLOAD_MB = 10;

/** A file input that won't submit a file over the size limit, and says why. */
export function FileInput({ maxMb = MAX_UPLOAD_MB, ...props }: Omit<ComponentProps<"input">, "type"> & { maxMb?: number }) {
  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.currentTarget.files?.[0];
    e.currentTarget.setCustomValidity(f && f.size > maxMb * 1024 * 1024 ? `The file must be ${maxMb} MB or smaller. This one is ${(f.size / 1024 / 1024).toFixed(1)} MB.` : "");
    if (f && f.size > maxMb * 1024 * 1024) e.currentTarget.reportValidity();
    props.onChange?.(e);
  };
  return <Input {...props} type="file" onChange={onChange} />;
}

// Submitting through a transition skips React's form status, so share the pending flag ourselves.
const PendingContext = createContext(false);
function Pending({ pending, children }: { pending: boolean; children: ReactNode }) {
  return <PendingContext.Provider value={pending}>{children}</PendingContext.Provider>;
}

/** A submit button that shows it's working while its form is being sent. */
export function SubmitButton({
  children,
  pendingLabel,
  variant = "primary",
  size = "md",
  name,
  value,
  className,
}: {
  children: ReactNode;
  pendingLabel?: string;
  variant?: "primary" | "brand" | "secondary" | "ghost";
  size?: "sm" | "md";
  name?: string;
  value?: string;
  className?: string;
}) {
  const formPending = useFormStatus().pending;
  const pending = useContext(PendingContext) || formPending;
  return (
    <Button type="submit" variant={variant} size={size} name={name} value={value} disabled={pending} className={className}>
      {pending && pendingLabel ? pendingLabel : children}
    </Button>
  );
}
