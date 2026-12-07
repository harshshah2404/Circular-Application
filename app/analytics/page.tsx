import type { Metadata } from "next";
import AgeingAnalytics from "@/components/modules/ageing-analytics";
import { requireRole } from "@/lib/access-control";
import { loadAnalyticsData } from "@/lib/analytics-data";

export const metadata: Metadata = { title: "Ageing Analytics" };

export default async function AnalyticsPage() {
  await requireRole(["Admin", "Management"]);
  const initialResult = await loadAnalyticsData();
  return <AgeingAnalytics initialResult={initialResult} />;
}
