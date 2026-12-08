"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./ui";

// One entry per module from the original SMB Boards. `href` set = live; otherwise shown as "Soon".
// When you port another board, give it an href and build its pages under src/app/(app)/.
const MODULES: { label: string; href?: string; children?: { label: string; href: string }[] }[] = [
  { label: "Dashboard" },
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
  { label: "Supplier compliance" },
  { label: "Business health audit" },
  { label: "AI concierge" },
  { label: "Startup toolkit" },
];

/** Reads the current URL to highlight the active link. Render inside <Suspense> with <NavLinks path="" /> as the fallback. */
export function SidebarNav() {
  return <NavLinks path={usePathname()} />;
}

// Closes the phone menu (a <details> element) after a link is tapped.
const closeMenu = (e: React.MouseEvent<HTMLElement>) => e.currentTarget.closest("details")?.removeAttribute("open");

export function NavLinks({ path }: { path: string }) {
  const isActive = (href: string) =>
    href === "/procurement" ? path === href : path === href || path.startsWith(href + "/");

  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5">
      {MODULES.map((m) =>
        m.href ? (
          <div key={m.label}>
            <Link href={m.href} className="block rounded-lg px-2.5 py-1.5 text-sm font-semibold">
              {m.label}
            </Link>
            <div className="ml-2 border-l border-line pl-2">
              {m.children?.map((c) => (
                <Link
                  key={c.href}
                  href={c.href}
                  onClick={closeMenu}
                  aria-current={isActive(c.href) ? "page" : undefined}
                  className={cx(
                    "block rounded-lg px-2.5 py-1.5 text-sm",
                    isActive(c.href) ? "bg-tile-2 font-semibold" : "text-muted hover:bg-tile-2 hover:text-ink"
                  )}
                >
                  {c.label}
                </Link>
              ))}
            </div>
          </div>
        ) : (
          <span key={m.label} className="flex items-center rounded-lg px-2.5 py-1.5 text-sm text-muted">
            {m.label}
            <span className="ml-auto rounded-full bg-tile-2 px-2 text-[11px] font-semibold">Soon</span>
          </span>
        )
      )}
    </nav>
  );
}
