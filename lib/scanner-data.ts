import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { batchGetRanges_ } from "@/lib/sheets";
import { readReferenceMaps_ } from "@/lib/greige-reference";
import { buildScannerDataFromRows_ } from "@/lib/scanner-logic";
import type { ScannerDataResult } from "@/lib/scanner-types";

export const SCANNER_CACHE_TAG = "scanner-data";

async function getCachedScannerData(role: string): Promise<ScannerDataResult> {
  "use cache";
  cacheLife("minutes");
  cacheTag(SCANNER_CACHE_TAG);

  const [reference, [orderRows, allottedRows, shippedRows]] = await Promise.all([
    readReferenceMaps_(),
    batchGetRanges_([
      "Orders!A1:L",
      "Allotted_Orders!A1:M",
      "Shipped_orders!A1:L",
    ]),
  ]);
  return buildScannerDataFromRows_(reference, role, orderRows, allottedRows, shippedRows);
}

export async function loadScannerData(role: string): Promise<ScannerDataResult> {
  try {
    return await getCachedScannerData(role);
  } catch (error) {
    console.error("Could not load Scanner data from Google Sheets.", error);
    return {
      status: "ERROR",
      message: "Scanner data could not be loaded. Confirm the Orders, Allotted_Orders, Shipped_orders, and Reference sheets are available.",
    };
  }
}
