// The signed-in frame shared by every portal: sidebar with that portal's menu, account box,
// and (in demo mode) the "Viewing as" bar. Each portal's layout passes its own menu.
import Image from "next/image";
import { Suspense, type ReactNode } from "react";
import { switchOrgAction } from "@/app/account/actions";
import { signOut } from "@/app/login/actions";
import { isAiEnabled, isDemoMode } from "@/lib/env";
import { ORG_TYPE_LABEL } from "@/lib/platform/domain";
import { getSession } from "@/lib/session";
import { DemoBar } from "./demo-bar";
import type { NavItem } from "./portal-nav";
import { NavLinks, SidebarNav } from "./sidebar-nav";
import { Skeleton } from "./ui";

async function Account() {
  const s = await getSession();
  if (!s) return null;
  const others = s.memberships.filter((m) => m.orgId !== s.orgId);
  return (
    <div className="rounded-xl border border-line bg-bg p-3">
      <div className="truncate text-sm font-semibold">{s.orgName}</div>
      <div className="truncate text-xs text-muted">
        {ORG_TYPE_LABEL[s.orgType]} · {s.email}
      </div>
      {others.length > 0 && (
        <form action={switchOrgAction} className="mt-2 space-y-1">
          {others.map((m) => (
            <button key={m.orgId} name="orgId" value={m.orgId} className="block w-full truncate text-left text-xs text-muted underline underline-offset-2 hover:text-ink">
              Switch to {m.orgName} ({ORG_TYPE_LABEL[m.orgType]})
            </button>
          ))}
        </form>
      )}
      {!isDemoMode && (
        <form action={signOut} className="mt-2">
          <button className="text-xs text-muted underline underline-offset-2 hover:text-ink">Sign out</button>
        </form>
      )}
    </div>
  );
}

export function AppShell({ items, children }: { items: NavItem[]; children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <DemoBar />
      <div className="flex flex-1">
        <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col gap-4 overflow-y-auto border-r border-line bg-side p-3 md:flex">
          <Image src="/smb-logo.png" alt="Start My Business" width={150} height={18} className="logo-plate mx-2 mt-2 mb-2 h-auto" priority />
          <Suspense fallback={<NavLinks path="" items={items} />}>
            <SidebarNav items={items} />
          </Suspense>
          <div className="mt-auto space-y-2">
            {!isAiEnabled && <p className="rounded-xl bg-warn-soft px-3 py-2 text-xs text-warn">Claude not connected.</p>}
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
              <div className="absolute right-0 z-10 mt-2 w-64 space-y-3 rounded-2xl border border-line bg-bg p-2 shadow-lg">
                <Suspense fallback={<NavLinks path="" items={items} />}>
                  <SidebarNav items={items} />
                </Suspense>
                <Suspense fallback={null}>
                  <Account />
                </Suspense>
              </div>
            </details>
          </header>
          <div className="mx-auto max-w-6xl px-5 py-8 md:px-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
