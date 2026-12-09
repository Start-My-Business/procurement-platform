// The health audit is open to signed-out visitors (docs/DECISIONS.md, P3-2): they get the public
// frame; a signed-in customer gets their portal around it. Each page checks access itself.
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { CUSTOMER_NAV } from "@/components/portal-nav";
import { PublicShell } from "@/components/public-shell";
import { Skeleton } from "@/components/ui";
import { getSession } from "@/lib/session";

async function Frame({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (session?.orgType === "customer") return <AppShell items={CUSTOMER_NAV}>{children}</AppShell>;
  return <PublicShell width="wide">{children}</PublicShell>;
}

export default function HealthAuditLayout({ children }: LayoutProps<"/health-audit">) {
  return (
    <Suspense
      fallback={
        <PublicShell width="wide">
          <Skeleton className="h-64" />
        </PublicShell>
      }
    >
      <Frame>{children}</Frame>
    </Suspense>
  );
}
