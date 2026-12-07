import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import "./globals.css";
import AppShell from "@/components/layout/app-shell";
import AccessDenied from "@/components/auth/access-denied";
import { requireAuth, requireRole, type UserRole } from "@/lib/access-control";
import { navigationItems } from "@/lib/navigation";

export const metadata: Metadata = {
  title: {
    default: "Circular Textiles | WMS",
    template: "%s | Circular Textiles WMS",
  },
  description: "Circular Textiles warehouse management system frontend.",
};

export const instant = false;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  await connection();
  const pathname = (await headers()).get("x-pathname") ?? "/";
  if (pathname === "/login") {
    return (
      <html lang="en">
        <body>{children}</body>
      </html>
    );
  }

  const matchingNavigation = navigationItems.find((item) =>
    item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`),
  );
  const isAccessControlRoute = pathname === "/access-control" || pathname.startsWith("/access-control/");
  const allowedRoles: readonly UserRole[] | undefined = pathname === "/unauthorized"
    ? undefined
    : isAccessControlRoute
      ? ["Admin"]
      : matchingNavigation?.roles ?? ["Admin", "Management", "Floor"];
  const context = allowedRoles
    ? await requireRole([...allowedRoles])
    : await requireAuth();

  return (
    <html lang="en">
      <body>
        <AppShell context={context}>
          {pathname === "/unauthorized"
            ? <AccessDenied context={context} />
            : children}
        </AppShell>
      </body>
    </html>
  );
}
