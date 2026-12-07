import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { getGoogleSheetsConnection } from "@/lib/google-sheets";
import { batchGetRanges_ } from "@/lib/sheets";
import { readReferenceMaps_ } from "@/lib/greige-reference";
import type { SheetRow } from "@/lib/helpers";
import { buildOrderTracker_, buildSalesData_, computeNextOrderId_ } from "@/lib/sales-logic";
import { SALES_CACHE_TAG, SALES_TRACKER_CACHE_TAG } from "@/lib/sales-cache";
import type {
  SalesBootstrap,
  SalesData,
  SearchOrderTrackerResponse,
} from "@/lib/sales-types";
import type { AccessRole } from "@/lib/greige-types";

interface ReadSalesRangeOptions {
  requiredSheets?: readonly string[];
}

export async function readSalesRanges_(
  ranges: readonly string[],
  options: ReadSalesRangeOptions = {},
): Promise<SheetRow[][]> {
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
  const requiredSheets = new Set(options.requiredSheets ?? []);
  const missingRequired = [...requiredSheets].filter((title) => !existingSheets.has(title));
  if (missingRequired.length > 0) {
    throw new Error(`Required Google Sheets tab(s) are unavailable: ${missingRequired.join(", ")}.`);
  }

  const presentRanges: string[] = [];
  const resultIndexes: number[] = [];
  for (let index = 0; index < ranges.length; index += 1) {
    const sheetName = ranges[index].split("!")[0];
    if (!existingSheets.has(sheetName)) continue;
    presentRanges.push(ranges[index]);
    resultIndexes.push(index);
  }
  const presentRows = presentRanges.length ? await batchGetRanges_(presentRanges) : [];
  const result = ranges.map(() => [] as SheetRow[]);
  for (let index = 0; index < resultIndexes.length; index += 1) {
    result[resultIndexes[index]] = presentRows[index];
  }
  return result;
}

async function getCachedSalesData_(): Promise<SalesData> {
  "use cache";
  cacheLife("minutes");
  cacheTag(SALES_CACHE_TAG);
  const ranges = [
    "Orders!A1:K",
    "Pick_Slip_Log!B2:B",
    "Dispatch_Slip_Log!A1:H",
    "Orders!A2:A",
    "Orders_Immutable!A2:A",
    "Allotted_Orders!A2:A",
    "Discarded_Orders!A2:A",
  ];
  const [orderRows, pickRows, dispatchRows, ...orderIdColumns] = await readSalesRanges_(ranges, {
    requiredSheets: ["Orders"],
  });
  const nextOrderId = computeNextOrderId_(orderIdColumns);
  return buildSalesData_(orderRows, pickRows, dispatchRows, nextOrderId);
}

export async function loadSalesData_(): Promise<SalesData> {
  return getCachedSalesData_();
}

export async function loadSalesBootstrap_(role: AccessRole): Promise<SalesBootstrap> {
  const emptySalesData: SalesData = { nextOrderId: 2135, openOrders: [], uninvoicedSlips: [] };
  if (role === "Unauthorized") {
    return {
      status: "ERROR",
      message: "Access denied. Ask an administrator to grant Sales access.",
      role,
      salesData: emptySalesData,
      parties: [],
      qualities: [],
    };
  }
  try {
    const [salesData, reference] = await Promise.all([
      loadSalesData_(),
      readReferenceMaps_(),
    ]);
    return {
      status: "SUCCESS",
      role,
      salesData,
      parties: reference.parties,
      qualities: reference.qualities,
    };
  } catch (error) {
    console.error("Could not load Sales data from Google Sheets.", error);
    return {
      status: "ERROR",
      message: "Sales data could not be loaded. Confirm the Orders, Dispatch_Slip_Log, and Reference sheets are available.",
      role,
      salesData: emptySalesData,
      parties: [],
      qualities: [],
    };
  }
}

async function getCachedOrderTracker_(query: string): Promise<SearchOrderTrackerResponse> {
  "use cache";
  cacheLife("minutes");
  cacheTag(SALES_TRACKER_CACHE_TAG);
  const [orders, allotted, shipped, discarded, dispatch, immutable] = await readSalesRanges_(
    [
      "Orders!A1:L",
      "Allotted_Orders!A1:N",
      "Shipped_orders!A1:N",
      "Discarded_Orders!A1:N",
      "Dispatch_Slip_Log!A1:H",
      "Orders_Immutable!A1:M",
    ],
  );
  return buildOrderTracker_(query, orders, allotted, shipped, discarded, dispatch, immutable, false);
}

export async function loadOrderTracker_(query: string): Promise<SearchOrderTrackerResponse> {
  return getCachedOrderTracker_(query);
}
