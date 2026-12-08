// Supplier portal. Each page also checks requireSupplier() itself.
import { AppShell } from "@/components/app-shell";
import { SUPPLIER_NAV } from "@/components/portal-nav";

export default function SupplierLayout({ children }: LayoutProps<"/supplier">) {
  return <AppShell items={SUPPLIER_NAV}>{children}</AppShell>;
}
