// Staff console. Each page also checks requireStaff() itself.
import { AppShell } from "@/components/app-shell";
import { STAFF_NAV } from "@/components/portal-nav";

export default function StaffLayout({ children }: LayoutProps<"/staff">) {
  return <AppShell items={STAFF_NAV}>{children}</AppShell>;
}
