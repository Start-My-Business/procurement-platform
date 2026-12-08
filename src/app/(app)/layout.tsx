// Customer portal. Each page and action also checks requireCustomer() itself.
import { AppShell } from "@/components/app-shell";
import { CUSTOMER_NAV } from "@/components/portal-nav";

export default function CustomerLayout({ children }: LayoutProps<"/">) {
  return <AppShell items={CUSTOMER_NAV}>{children}</AppShell>;
}
