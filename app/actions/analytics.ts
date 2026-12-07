"use server";

import { revalidatePath, revalidateTag, updateTag } from "next/cache";
import { requireRole } from "@/lib/access-control";
import { ANALYTICS_CACHE_TAG } from "@/lib/analytics-cache";
import { loadAnalyticsData } from "@/lib/analytics-data";
import type { AnalyticsResult } from "@/lib/analytics-types";

export async function refreshAnalyticsAction(): Promise<AnalyticsResult> {
  await requireRole(["Admin", "Management"]);
  try {
    updateTag(ANALYTICS_CACHE_TAG);
    revalidateTag(ANALYTICS_CACHE_TAG, "max");
    revalidatePath("/analytics");
    return await loadAnalyticsData();
  } catch (error) {
    console.error("Could not refresh Analytics data.", error);
    return {
      status: "ERROR",
      code: "SHEETS_UNAVAILABLE",
      message: "Analytics data could not be refreshed. Check the Sheets connection and try again.",
    };
  }
}
