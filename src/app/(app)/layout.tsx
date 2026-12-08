import Image from "next/image";
import { Suspense } from "react";
import { NavLinks, SidebarNav } from "@/components/sidebar-nav";
import { Skeleton } from "@/components/ui";
import { isAiEnabled, isDemoMode } from "@/lib/env";
import { requireSession } from "@/lib/session";
import { signOut } from "../login/actions";

async function Account() {
  const s = await requireSession();
  return (
    <div className="rounded-xl border border-line bg-bg p-3">
      <div className="truncate text-sm font-semibold">{s.orgName}</div>
      <div className="truncate text-xs text-muted">{s.email}</div>
      {!isDemoMode && (
        <form action={signOut} className="mt-2">
          <button className="text-xs text-muted underline underline-offset-2 hover:text-ink">Sign out</button>
        </form>
      )}
    </div>
  );
}

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col gap-4 overflow-y-auto border-r border-line bg-side p-3 md:flex">
        <Image src="/smb-logo.png" alt="Start My Business" width={150} height={18} className="logo-plate mx-2 mt-2 mb-2 h-auto" priority />
        <Suspense fallback={<NavLinks path="" />}>
          <SidebarNav />
        </Suspense>
        <div className="mt-auto space-y-2">
          {(isDemoMode || !isAiEnabled) && (
            <p className="rounded-xl bg-warn-soft px-3 py-2 text-xs text-warn">
              {isDemoMode ? "Demo mode: sample data, resets on restart." : ""} {!isAiEnabled ? "Claude not connected." : ""}
            </p>
          )}
          <Suspense fallback={<Skeleton className="h-16" />}>
            <Account />
          </Suspense>
        </div>
      </aside>
      <main className="min-w-0 flex-1">
        {/* Phones: the sidebar is hidden, so show a top bar with the same links in a menu. */}
        <header className="flex items-center justify-between border-b border-line bg-side px-4 py-3 md:hidden">
          <Image src="/smb-logo.png" alt="Start My Business" width={130} height={16} className="logo-plate h-auto" priority />
          <details className="relative">
            <summary className="cursor-pointer list-none rounded-full border border-line bg-bg px-3 py-1.5 text-sm font-semibold">Menu</summary>
            <div className="absolute right-0 z-10 mt-2 w-64 rounded-2xl border border-line bg-bg p-2 shadow-lg">
              <Suspense fallback={<NavLinks path="" />}>
                <SidebarNav />
              </Suspense>
            </div>
          </details>
        </header>
        <div className="mx-auto max-w-6xl px-5 py-8 md:px-8">{children}</div>
      </main>
    </div>
  );
}
