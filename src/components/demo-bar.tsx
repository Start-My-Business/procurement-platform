// Demo mode only: a bar to switch between sample personas (customer, second customer,
// supplier, SMB staff) so every portal can be tried without logging in.
import { Suspense } from "react";
import { switchDemoPersonaAction } from "@/app/account/actions";
import { isDemoMode } from "@/lib/env";
import { DEMO_VISITOR, demoState } from "@/lib/platform/demo-store";
import { getSession } from "@/lib/session";
import { cx } from "./ui";

async function Personas() {
  const current = (await getSession())?.demoPersonaId ?? DEMO_VISITOR;
  return (
    <form action={switchDemoPersonaAction} className="flex flex-wrap items-center gap-1.5">
      {[...demoState().personas, { id: DEMO_VISITOR, label: "Signed out (visitor)" }].map((p) => (
        <button
          key={p.id}
          name="persona"
          value={p.id}
          aria-pressed={p.id === current}
          className={cx(
            "rounded-full border px-2.5 py-1 text-xs font-semibold",
            p.id === current ? "border-ink bg-ink text-bg" : "border-line bg-bg text-ink hover:bg-tile-2"
          )}
        >
          {p.label}
        </button>
      ))}
    </form>
  );
}

export function DemoBar() {
  if (!isDemoMode) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-warn-soft px-4 py-2 text-xs text-warn">
      <span className="font-semibold">Demo mode, sample data. Viewing as:</span>
      <Suspense fallback={<span>…</span>}>
        <Personas />
      </Suspense>
    </div>
  );
}
