import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PublicShell } from "@/components/public-shell";
import { StageQuestion } from "@/components/stage-question";
import { Badge, Notice } from "@/components/ui";
import { FRONT_DOOR_QUESTION } from "@/lib/platform/domain";

export const metadata: Metadata = { title: { absolute: "Start My Business" } };

// The front door. Signed-in visitors are sent on to their portal by the proxy (src/proxy.ts).
async function ChoiceError({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const sp = await searchParams;
  return sp.error === "choose" ? <Notice tone="bad">Choose one of the two answers to continue.</Notice> : null;
}

export default function FrontDoor(props: PageProps<"/">) {
  return (
    <PublicShell width="wide">
      <div className="grid gap-10 md:grid-cols-[1fr_220px]">
        <div className="space-y-6">
          <div>
            <h1 className="text-[28px] leading-tight font-extrabold tracking-tight md:text-[32px]">{FRONT_DOOR_QUESTION}</h1>
            <p className="mt-2 text-muted">We&apos;ll take you to the right place to start. You can change your answer later.</p>
          </div>
          <Suspense>
            <ChoiceError searchParams={props.searchParams} />
          </Suspense>
          <StageQuestion />
          <Link href="/concierge" className="block rounded-xl border border-line px-4 py-3 hover:bg-tile">
            <span className="block font-semibold">Not sure where to start? Talk it through with our AI concierge</span>
            <span className="block text-[13px] text-muted">One question at a time. A free report and a plan, no account needed.</span>
          </Link>
          <p className="text-sm text-muted">
            Already have an account?{" "}
            <Link href="/login" className="font-semibold text-ink underline underline-offset-2">
              Sign in
            </Link>
          </p>
        </div>
        <aside aria-label="Other ways in" className="space-y-3 border-line md:border-l md:pl-8">
          <p className="text-[13px] font-semibold text-muted">Not a business owner?</p>
          <Link href="/join/supplier" className="block rounded-xl border border-line px-4 py-3 hover:bg-tile">
            <span className="block font-semibold">I&apos;m a supplier</span>
            <span className="block text-[13px] text-muted">Join the approved panel</span>
          </Link>
          <Link href="/join/accountant" className="block rounded-xl border border-line px-4 py-3 hover:bg-tile">
            <span className="flex items-center gap-2 font-semibold">
              I&apos;m an accountant <Badge>Coming soon</Badge>
            </span>
            <span className="block text-[13px] text-muted">For accountancy practices</span>
          </Link>
        </aside>
      </div>
    </PublicShell>
  );
}
