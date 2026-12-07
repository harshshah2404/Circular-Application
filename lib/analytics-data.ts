import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { getGoogleSheetsConnection } from "@/lib/google-sheets";
import { batchGetRanges_ } from "@/lib/sheets";
import { ANALYTICS_CACHE_TAG } from "@/lib/analytics-cache";
import { buildAnalyticsData } from "@/lib/analytics-logic";
import type { AnalyticsResult } from "@/lib/analytics-types";

const ANALYTICS_SHEETS = [
  "Inventory_Tracker",
  "Orders",
  "Allotted_Orders",
  "Job_Work_Ledger",
] as const;

async function getCachedAnalyticsData(): Promise<AnalyticsResult> {
  "use cache";
  cacheLife("minutes");
  cacheTag(ANALYTICS_CACHE_TAG);

  const { sheets, spreadsheetId } = getGoogleSheetsConnection();
  const metadata = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: "sheets(properties(title))",
  });
  const existingSheets = new Set(
    (metadata.data.sheets ?? [])
      .map((sheet) => sheet.properties?.title)
      .filter((title): title is string => Boolean(title)),
  );
  const missingSheets = ANALYTICS_SHEETS.filter((sheet) => !existingSheets.has(sheet));
  if (missingSheets.length > 0) {
    return {
      status: "ERROR",
      code: "MISSING_SHEETS",
      message: `Required Google Sheets tabs are unavailable: ${missingSheets.join(", ")}.`,
    };
  }

  const [inventoryRows, orderRows, allottedRows, jobWorkRows] = await batchGetRanges_([
    "Inventory_Tracker!A1:R",
    "Orders!A1:J",
    "Allotted_Orders!A1:H",
    "Job_Work_Ledger!A1:H",
  ]);
  return buildAnalyticsData(inventoryRows, orderRows, allottedRows, jobWorkRows);
}

export async function loadAnalyticsData(): Promise<AnalyticsResult> {
  try {
    return await getCachedAnalyticsData();
  } catch (error) {
    console.error("Could not load Analytics data from Google Sheets.", error);
    return {
      status: "ERROR",
      code: "SHEETS_UNAVAILABLE",
      message: "Analytics data could not be loaded. Check the Sheets connection and required inventory tabs, then refresh.",
    };
  }
}
