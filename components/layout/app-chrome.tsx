"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { navigationItems } from "@/lib/navigation";
import type { AccessContext } from "@/lib/access-control";
import { SignOutButton } from "@/components/auth/auth-buttons";

const bottomNavIds = ["pivotview", "fginward", "sales", "scanner"];

function isActive(href: string, pathname: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

export default function AppChrome({
  children,
  context,
}: {
  children: ReactNode;
  context: AccessContext;
}) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const activeTitle = pathname === "/unauthorized"
    ? "Access status"
    : navigationItems.find((item) => isActive(item.href, pathname))?.title ?? "Circular Textiles";
  const visibleItems = navigationItems.filter((item) =>
    item.roles.some((role) => role === context.role),
  );
  const bottomItems = visibleItems.filter((item) => bottomNavIds.includes(item.id));

  return (
    <div className="app-shell">
      <aside className={`app-sidebar${drawerOpen ? " is-open" : ""}`} id="app-sidebar" aria-label="Application sidebar">
        <div className="sidebar-brand">
          <div className="brand-line">
            <strong>Circular Textiles</strong>
            <span className="env-badge">WMS Test</span>
          </div>
        </div>
        <div className="user-info">
          <span>{context.email}</span>
          <small className="role-badge">{context.role}</small>
          <SignOutButton />
        </div>
        <nav className="desktop-nav" aria-label="Main navigation">
          {visibleItems.map((item) => (
            <Link
              aria-current={isActive(item.href, pathname) ? "page" : undefined}
              className="nav-link"
              href={item.href}
              key={item.id}
              onClick={() => setDrawerOpen(false)}
            >
              <span aria-hidden="true" className="nav-icon">{item.icon}</span>
              <span>{item.title}</span>
            </Link>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div>Data source: not connected</div>
        </div>
      </aside>

      {drawerOpen && (
        <button
          aria-label="Close navigation menu"
          className="sidebar-backdrop"
          onClick={() => setDrawerOpen(false)}
          type="button"
        />
      )}

      <div className="workspace">
        <header className="mobile-topbar">
          <div className="topbar-controls">
            <button
              aria-controls="app-sidebar"
              aria-expanded={drawerOpen}
              className="menu-button"
              onClick={() => setDrawerOpen((open) => !open)}
              type="button"
            >
              ☰ <span className="sr-only">Menu</span>
            </button>
            <div>
              <div className="topbar-brand">{activeTitle}</div>
              <div className="topbar-subtitle">{context.email} · {context.role}</div>
            </div>
          </div>
          <span className="tag tag-brand">{context.role}</span>
        </header>
        <main className="workspace-main" id="main-content" tabIndex={-1}>
          {children}
        </main>
      </div>

      <nav aria-label="Mobile shortcuts" className="mobile-bottom-nav">
        {bottomItems.map((item) => (
          <Link
            aria-current={isActive(item.href, pathname) ? "page" : undefined}
            href={item.href}
            key={item.id}
            onClick={() => setDrawerOpen(false)}
          >
            <span aria-hidden="true" className="nav-icon">{item.icon}</span>
            <span>{item.short}</span>
          </Link>
        ))}
        <button
          aria-controls="app-sidebar"
          aria-expanded={drawerOpen}
          className="mobile-more-button"
          onClick={() => setDrawerOpen((open) => !open)}
          type="button"
        >
          <span aria-hidden="true" className="nav-icon">☰</span>
          <span>More</span>
        </button>
      </nav>
    </div>
  );
}
