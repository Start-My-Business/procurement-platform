// The accountant portal (BUILD_SPEC Phase 7). Each page also checks requirePractice() itself.
import { AppShell } from "@/components/app-shell";
import { PRACTICE_NAV } from "@/components/portal-nav";

export default function PracticeLayout({ children }: LayoutProps<"/practice">) {
  return <AppShell items={PRACTICE_NAV}>{children}</AppShell>;
}
