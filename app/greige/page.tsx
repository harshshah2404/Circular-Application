import type { Metadata } from "next";
import GreigeWorkspace from "@/components/modules/greige-workspace";
import { buildAuthBootstrap_ } from "@/lib/greige-data";

export const metadata: Metadata = { title: "Greige Intake & Mill Issue" };

export default async function GreigePage() {
  const bootstrap = await buildAuthBootstrap_();
  return <GreigeWorkspace bootstrap={bootstrap} />;
}
