import type { ReactNode } from "react";
import type { AccessContext } from "@/lib/access-control";
import AppChrome from "./app-chrome";

export default function AppShell({
  children,
  context,
}: {
  children: ReactNode;
  context: AccessContext;
}) {
  return (
    <>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <AppChrome context={context}>{children}</AppChrome>
    </>
  );
}
