"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavItem } from "./portal-nav";
import { cx } from "./ui";

/** Reads the current URL to highlight the active link. Render inside <Suspense> with <NavLinks path="" /> as the fallback. */
export function SidebarNav({ items }: { items: NavItem[] }) {
  return <NavLinks path={usePathname()} items={items} />;
}

// Closes the phone menu (a <details> element) after a link is tapped.
const closeMenu = (e: React.MouseEvent<HTMLElement>) => e.currentTarget.closest("details")?.removeAttribute("open");

export function NavLinks({ path, items }: { path: string; items: NavItem[] }) {
  // A module's own page (e.g. /staff) is only active on exactly that URL; other links also match their sub-pages.
  const isActive = (href: string, moduleHref?: string) =>
    href === moduleHref ? path === href : path === href || path.startsWith(href + "/");

  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5">
      {items.map((m) =>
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
                  aria-current={isActive(c.href, m.href) ? "page" : undefined}
                  className={cx(
                    "block rounded-lg px-2.5 py-1.5 text-sm",
                    isActive(c.href, m.href) ? "bg-tile-2 font-semibold" : "text-muted hover:bg-tile-2 hover:text-ink"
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
