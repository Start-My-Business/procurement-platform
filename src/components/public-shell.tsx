// The frame for pages people see before they're in a portal: the front door, sign-up and sign-in.
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { DemoBar } from "./demo-bar";
import { cx } from "./ui";

export function PublicShell({ children, width = "narrow" }: { children: ReactNode; width?: "narrow" | "wide" }) {
  return (
    <div className="flex min-h-screen flex-col bg-side">
      <DemoBar />
      <header className="px-5 py-5 md:px-8">
        <Link href="/" aria-label="Start My Business home" className="inline-block">
          <Image src="/smb-logo.png" alt="Start My Business" width={170} height={21} className="logo-plate h-auto" priority />
        </Link>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pb-16 md:items-center">
        <div className={cx("w-full rounded-3xl border border-line bg-bg p-6 md:p-10", width === "wide" ? "max-w-4xl" : "max-w-md")}>{children}</div>
      </main>
    </div>
  );
}
