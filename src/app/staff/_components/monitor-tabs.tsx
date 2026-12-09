import { LinkTabs } from "@/components/ui";

/** Suppliers and Customers monitoring tabs (prototype supplier-compliance.html, staff view). */
export function MonitorTabs({ current }: { current: "suppliers" | "customers" }) {
  return (
    <div className="mb-6">
      <LinkTabs
        label="Monitoring"
        current={current}
        tabs={[
          { id: "suppliers", label: "Suppliers", href: "/staff/suppliers" },
          { id: "customers", label: "Customers", href: "/staff/customers" },
        ]}
      />
    </div>
  );
}
