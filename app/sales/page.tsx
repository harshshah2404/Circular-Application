import type { Metadata } from "next";
import SalesOffice from "@/components/modules/sales-office";
import { getCurrentAccessContext } from "@/lib/access-control";
import { loadSalesBootstrap_ } from "@/lib/sales-data";

export const metadata: Metadata = { title: "Sales Order & Dispatch" };

export default async function SalesPage() {
  const context = await getCurrentAccessContext();
  const initialData = await loadSalesBootstrap_(context.role);
  return <SalesOffice initialData={initialData} />;
}
