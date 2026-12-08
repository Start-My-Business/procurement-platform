// "Is your business new, or already trading?" as two large buttons. Works without JavaScript.
import { chooseStageAction } from "@/app/welcome/actions";
import { STAGE_OPTIONS, type BusinessStage } from "@/lib/platform/domain";
import { cx } from "./ui";

export function StageQuestion({ current }: { current?: BusinessStage | null }) {
  return (
    <form action={chooseStageAction} className="grid gap-3 sm:grid-cols-2">
      {STAGE_OPTIONS.map((o) => (
        <button
          key={o.value}
          name="stage"
          value={o.value}
          aria-pressed={current ? current === o.value : undefined}
          className={cx(
            "rounded-2xl border-2 px-5 py-5 text-left transition-colors hover:border-ink",
            current === o.value ? "border-ink bg-tile" : "border-line bg-bg"
          )}
        >
          <span className="block text-[17px] font-bold">{o.label}</span>
          <span className="mt-1 block text-sm text-muted">{o.hint}</span>
        </button>
      ))}
    </form>
  );
}
