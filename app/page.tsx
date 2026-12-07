import type { Metadata } from "next";
import PivotDashboard from "@/components/modules/pivot-dashboard";
import { loadInventoryPivot } from "@/lib/inventory-pivot-data";

export const metadata: Metadata = { title: "Inventory Dashboard / Pivots" };

export default async function Home() {
  const data = await loadInventoryPivot();
  return <PivotDashboard data={data} />;
}
