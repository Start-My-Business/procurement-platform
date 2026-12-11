// The menu for each portal. An item with an href is live; without one it shows as "Soon".
// When you build a module, give it an href and add its pages.
export type NavItem = { label: string; href?: string; children?: { label: string; href: string }[] };

export const CUSTOMER_NAV: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", children: [{ label: "Overview", href: "/dashboard" }] },
  {
    label: "Procurement",
    href: "/procurement",
    children: [
      { label: "Overview", href: "/procurement" },
      { label: "Requests", href: "/procurement/requests" },
      { label: "New request", href: "/procurement/new" },
      { label: "Approved suppliers", href: "/procurement/suppliers" },
    ],
  },
  {
    label: "Business health audit",
    href: "/health-audit",
    children: [
      { label: "Overview", href: "/health-audit" },
      { label: "Latest results", href: "/health-audit/results" },
    ],
  },
  {
    label: "AI concierge",
    href: "/concierge",
    children: [
      { label: "Concierge", href: "/concierge" },
      { label: "Your plan", href: "/concierge/plan" },
      { label: "Reports", href: "/concierge/reports" },
    ],
  },
  {
    label: "Startup toolkit",
    href: "/toolkit",
    children: [
      { label: "My journey", href: "/toolkit" },
      { label: "Recurring obligations", href: "/toolkit/obligations" },
    ],
  },
];

// Tab names follow the supplier portal in docs/reference/procurement.html.
export const SUPPLIER_NAV: NavItem[] = [
  {
    label: "Supplier portal",
    href: "/supplier",
    children: [
      { label: "Overview", href: "/supplier" },
      { label: "Quotes", href: "/supplier/quotes" },
      { label: "Jobs", href: "/supplier/jobs" },
      { label: "Standard packages", href: "/supplier/packages" },
      { label: "Platform fee & terms", href: "/supplier/terms" },
    ],
  },
  {
    label: "Compliance",
    href: "/supplier/compliance",
    children: [
      { label: "Compliance documents", href: "/supplier/compliance" },
      { label: "Code of Conduct", href: "/supplier/code" },
      { label: "Performance", href: "/supplier/performance" },
    ],
  },
];

export const STAFF_NAV: NavItem[] = [
  {
    label: "Staff console",
    href: "/staff",
    children: [
      { label: "Overview", href: "/staff" },
      { label: "Suppliers", href: "/staff/suppliers" },
      { label: "Supplier database", href: "/staff/supplier-database" },
      { label: "Customers", href: "/staff/customers" },
      { label: "Requests", href: "/staff/requests" },
      { label: "Standard packages", href: "/staff/packages" },
      { label: "Markup", href: "/staff/markup" },
      { label: "Health audits", href: "/staff/audits" },
      { label: "Practices", href: "/staff/practices" },
      { label: "Event log", href: "/staff/events" },
      { label: "Email outbox", href: "/staff/outbox" },
    ],
  },
];

// The accountant portal (BUILD_SPEC Phase 7, Route 3 in docs/reference/platform-workflows.html).
export const PRACTICE_NAV: NavItem[] = [
  {
    label: "Accountant portal",
    href: "/practice",
    children: [
      { label: "Overview", href: "/practice" },
      { label: "Client book", href: "/practice/clients" },
      { label: "Import clients", href: "/practice/import" },
      { label: "Referrals", href: "/practice/referrals" },
    ],
  },
];
