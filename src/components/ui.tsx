// Shared building blocks for every SMB module. Keep styling decisions here so
// pages stay consistent and boards ported later look like one product.
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

type Variant = "primary" | "brand" | "secondary" | "ghost";
const buttonBase =
  "inline-flex items-center justify-center gap-2 rounded-full font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50";
const buttonVariants: Record<Variant, string> = {
  primary: "bg-char text-bg hover:opacity-90",
  brand: "bg-brand text-white hover:opacity-90",
  secondary: "border border-line bg-bg text-ink hover:bg-tile",
  ghost: "text-muted hover:bg-tile hover:text-ink",
};
const buttonSizes = { sm: "px-3 py-1.5 text-[13px]", md: "px-4 py-2.5 text-sm" };

export function buttonClass(variant: Variant = "primary", size: keyof typeof buttonSizes = "md") {
  return cx(buttonBase, buttonVariants[variant], buttonSizes[size]);
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ComponentProps<"button"> & { variant?: Variant; size?: keyof typeof buttonSizes }) {
  return <button className={cx(buttonClass(variant, size), className)} {...props} />;
}

export function ButtonLink({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant; size?: keyof typeof buttonSizes }) {
  return <Link className={cx(buttonClass(variant, size), className)} {...props} />;
}

export function Card({ className, ...props }: ComponentProps<"section">) {
  return <section className={cx("rounded-2xl border border-line bg-bg", className)} {...props} />;
}

export function CardHeader({ title, action, sub }: { title: ReactNode; action?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3.5">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {sub && <p className="text-[13px] text-muted">{sub}</p>}
      </div>
      {action && <div className="ml-auto">{action}</div>}
    </div>
  );
}

export type Tone = "neutral" | "good" | "warn" | "bad" | "brand";
const tones: Record<Tone, string> = {
  neutral: "bg-tile-2 text-muted",
  good: "bg-good-soft text-good",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
  brand: "bg-brand-soft text-brand-ink",
};
export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={cx("inline-block rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap", tones[tone])}>
      {children}
    </span>
  );
}

export function PageHeader({ title, sub, action }: { title: string; sub?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[26px] font-extrabold tracking-tight">{title}</h1>
        {sub && <p className="mt-1 text-muted">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function Stat({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: Tone }) {
  const color = tone === "good" ? "text-good" : tone === "warn" ? "text-warn" : tone === "bad" ? "text-bad" : "";
  return (
    <div className="rounded-2xl border border-line p-4">
      <div className="text-[13px] text-muted">{label}</div>
      <div className={cx("mt-1 text-[28px] font-extrabold tracking-tight", color)}>{value}</div>
      {note && <div className="text-[12.5px] text-muted">{note}</div>}
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-2xl bg-tile px-6 py-12 text-center">
      <h2 className="text-lg font-bold">{title}</h2>
      {body && <p className="mx-auto mt-1 max-w-prose text-muted">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

const field =
  "w-full rounded-xl border border-line bg-tile px-3 py-2.5 text-[15px] text-ink placeholder:text-muted focus:border-ink focus:outline-none";
export const Input = ({ className, ...p }: ComponentProps<"input">) => <input className={cx(field, className)} {...p} />;
export const Textarea = ({ className, ...p }: ComponentProps<"textarea">) => (
  <textarea className={cx(field, "min-h-24 resize-y", className)} {...p} />
);
export const Select = ({ className, ...p }: ComponentProps<"select">) => <select className={cx(field, className)} {...p} />;

export function Field({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[13px] font-semibold">
        {label}
      </label>
      {children}
      {hint && <p className="text-[12.5px] text-muted">{hint}</p>}
    </div>
  );
}

export function Notice({ tone = "warn", children }: { tone?: Tone; children: ReactNode }) {
  return <div className={cx("rounded-xl px-4 py-3 text-sm", tones[tone])}>{children}</div>;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("animate-pulse rounded-2xl bg-tile", className)} />;
}

export function Table({ head, children }: { head: ReactNode[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} className="border-b border-line bg-tile px-4 py-2.5 text-left text-[13px] font-medium text-muted">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&_td]:border-b [&_td]:border-line [&_td]:px-4 [&_td]:py-3 [&_tr:last-child_td]:border-0">
          {children}
        </tbody>
      </table>
    </div>
  );
}

/** Where a request is up to (procurement.html tracker). */
export function Tracker({ steps, index }: { steps: string[]; index: number }) {
  return (
    <ol aria-label="Stage" className="grid gap-1.5 text-[13px]" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
      {steps.map((s, i) => (
        <li
          key={s}
          aria-current={i === index ? "step" : undefined}
          className={cx(
            "rounded-lg border-t-4 px-2 pt-1.5",
            i < index ? "border-good text-good" : i === index ? "border-char font-semibold text-ink" : "border-line text-muted"
          )}
        >
          {i < index && <span className="sr-only">Done: </span>}
          {s}
        </li>
      ))}
    </ol>
  );
}

/** A checkbox in a bordered panel, for confirmations such as accepting terms. */
export function CheckboxPanel({ name, children, required, defaultChecked }: { name: string; children: ReactNode; required?: boolean; defaultChecked?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-bg px-4 py-3 text-sm has-[:checked]:border-char has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus">
      <input type="checkbox" name={name} value="yes" required={required} defaultChecked={defaultChecked} className="mt-0.5 size-4 shrink-0 accent-[var(--char)]" />
      <span>{children}</span>
    </label>
  );
}

/** A radio choice with a title and a line of explanation. */
export function RadioCard({ name, value, title, children, required, defaultChecked }: { name: string; value: string; title: string; children?: ReactNode; required?: boolean; defaultChecked?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-bg px-4 py-3 text-sm has-[:checked]:border-char has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus">
      <input type="radio" name={name} value={value} required={required} defaultChecked={defaultChecked} className="mt-0.5 size-4 shrink-0 accent-[var(--char)]" />
      <span>
        <b className="block">{title}</b>
        {children && <span className="text-[12.5px] text-muted">{children}</span>}
      </span>
    </label>
  );
}

/** A bulleted list with a small heading; renders nothing when empty. */
export function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h3 className="mb-1 text-[13px] font-semibold">{title}</h3>
      <ul className="list-disc space-y-0.5 pl-5 text-sm">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </div>
  );
}

/** A disclosure for forms that are only needed sometimes (return a milestone, raise a change). */
export function Disclosure({ summary, children, open }: { summary: ReactNode; children: ReactNode; open?: boolean }) {
  return (
    <details open={open} className="group rounded-xl border border-line">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="text-muted transition-transform group-open:rotate-90">›</span>
        {summary}
      </summary>
      <div className="border-t border-line p-4">{children}</div>
    </details>
  );
}

/**
 * A score out of 100 in a ring. Compliance (supplier-compliance.html): green 90+, amber 70+.
 * Business health (health-audit.html): pass good={75} warn={50}.
 */
export function ScoreRing({ score, size = "md", good = 90, warn = 70, label = "Compliance score" }: { score: number; size?: "sm" | "md" | "lg"; good?: number; warn?: number; label?: string }) {
  const color = score >= good ? "border-good text-good" : score >= warn ? "border-warn text-warn" : "border-bad text-bad";
  const dims = { sm: "size-11 text-base border-[3px]", md: "size-16 text-xl border-4", lg: "size-20 text-2xl border-[5px]" }[size];
  return (
    <div role="img" aria-label={`${label} ${score} out of 100`} className={cx("grid shrink-0 place-items-center rounded-full font-extrabold", color, dims)}>
      {score}
    </div>
  );
}

/** Tabs that are links (each tab is its own address), so they work without JavaScript. */
export function LinkTabs({ tabs, current, label }: { tabs: { id: string; label: ReactNode; href: string }[]; current: string; label: string }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-1 border-b border-line">
      {tabs.map((t) => (
        <Link
          key={t.id}
          href={t.href}
          aria-current={t.id === current ? "page" : undefined}
          className={cx(
            "-mb-px border-b-2 px-3 py-2 text-sm font-semibold",
            t.id === current ? "border-char text-ink" : "border-transparent text-muted hover:text-ink"
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

/** A stat tile that filters a list when clicked (prototype stat band). */
export function StatLink({ label, value, tone, href, active, note }: { label: string; value: ReactNode; tone?: Tone; href: string; active?: boolean; note?: ReactNode }) {
  const color = tone === "good" ? "text-good" : tone === "warn" ? "text-warn" : tone === "bad" ? "text-bad" : "";
  return (
    <Link
      href={href}
      aria-current={active ? "true" : undefined}
      className={cx("block rounded-2xl border p-4 hover:bg-tile", active ? "border-char outline-2 outline-char" : "border-line")}
    >
      <div className="text-[13px] text-muted">
        {label}
        {active && <span className="ml-1 font-semibold text-ink">(filtered)</span>}
      </div>
      <div className={cx("mt-1 text-[28px] font-extrabold tracking-tight", color)}>{value}</div>
      {note && <div className="text-[12.5px] text-muted">{note}</div>}
    </Link>
  );
}

export type Bar = { label: string; display: string; value: number; href?: string; active?: boolean; flag?: string };
/**
 * A one-series breakdown (customer dashboard): one row per bar, label and value as text, so the
 * numbers read without the chart. One neutral hue; status is shown in words (flag), not colour.
 * A bar with an href opens the records behind it.
 */
export function BarList({ bars, max, label }: { bars: Bar[]; max?: number; label: string }) {
  const top = Math.max(max ?? 0, ...bars.map((b) => b.value), 1);
  return (
    <ul aria-label={label} className="space-y-1">
      {bars.map((b) => {
        const inner = (
          <>
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="min-w-0 truncate font-medium">{b.label}</span>
              <span className="shrink-0 font-semibold tabular-nums">
                {b.display}
                {b.flag && <span className="ml-2"><Badge tone="warn">{b.flag}</Badge></span>}
              </span>
            </div>
            <div aria-hidden className="mt-1 h-2 overflow-hidden rounded-full bg-tile-2">
              {b.value > 0 && <div className="h-full rounded-full bg-char" style={{ width: `${Math.max(2, Math.min(100, (b.value / top) * 100))}%` }} />}
            </div>
          </>
        );
        return (
          <li key={b.label + b.display}>
            {b.href ? (
              <Link
                href={b.href}
                scroll={false}
                aria-current={b.active ? "true" : undefined}
                aria-label={`${b.label}: ${b.display}${b.flag ? `, ${b.flag}` : ""}. Show the records behind it`}
                className={cx("block rounded-lg px-2 py-1.5 hover:bg-tile", b.active && "bg-tile outline-2 outline-char")}
              >
                {inner}
              </Link>
            ) : (
              <div className="px-2 py-1.5">{inner}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Green / amber / red, with the word as well as the colour. */
export function StatusDot({ status, label }: { status: "green" | "amber" | "red"; label?: string }) {
  const c = { green: "bg-good", amber: "bg-warn", red: "bg-bad" }[status];
  const word = label ?? { green: "OK", amber: "Check", red: "Action needed" }[status];
  return (
    <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold">
      <span aria-hidden className={cx("inline-block size-2.5 rounded-full", c)} />
      {word}
    </span>
  );
}

/** A 0-100 bar: green 75+, amber 50+, red below (health-audit.html). Null shows "Not scored yet". */
export function ScoreBar({ score, label }: { score: number | null; label: string }) {
  const c = score == null ? "" : score >= 75 ? "bg-good" : score >= 50 ? "bg-warn" : "bg-bad";
  return (
    <div>
      <div className="flex justify-between text-[13px]">
        <span className="font-semibold">{label}</span>
        <span className={score == null ? "text-muted" : "font-semibold"}>{score == null ? "Not scored yet" : `${score}/100`}</span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-tile-2" role="img" aria-label={score == null ? `${label}: not scored yet` : `${label}: ${score} out of 100`}>
        {score != null && <div className={cx("h-full rounded-full", c)} style={{ width: `${Math.max(3, score)}%` }} />}
      </div>
    </div>
  );
}
