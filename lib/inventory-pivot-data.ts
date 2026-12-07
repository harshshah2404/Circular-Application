import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getGoogleSheetsConnection } from "@/lib/google-sheets";
import {
  buildInventoryPivot,
  buildTakaDetails,
  type InventoryPivotResult,
  type SheetRow,
  type TakaDetailsResult,
} from "@/lib/inventory-pivot";

export const INVENTORY_PIVOT_CACHE_TAG = "inventory-pivot";
export const INVENTORY_CACHE_TAG = "inventory";

async function readSheetRanges(ranges: readonly string[]): Promise<SheetRow[][]> {
  const { sheets, spreadsheetId } = getGoogleSheetsConnection();
  const response = await sheets.spreadsheets.values.batchGet({
    spreadsheetId,
    ranges: [...ranges],
    valueRenderOption: "UNFORMATTED_VALUE",
    dateTimeRenderOption: "FORMATTED_STRING",
  });

  return ranges.map((_, index) => {
    const rows = response.data.valueRanges?.[index]?.values ?? [];
    return rows.map((row) => row.map((value: unknown) => value));
  });
}

async function getCachedInventoryPivot() {
  "use cache";
  cacheLife("minutes");
  cacheTag(INVENTORY_PIVOT_CACHE_TAG);
  cacheTag(INVENTORY_CACHE_TAG);

  const [inventoryRows, orderRows] = await readSheetRanges([
    "Inventory_Tracker!A1:E",
    "Orders!A1:K",
  ]);
  return buildInventoryPivot(inventoryRows, orderRows);
}

export async function loadInventoryPivot(): Promise<InventoryPivotResult> {
  try {
    return await getCachedInventoryPivot();
  } catch (error) {
    console.error("Could not load inventory pivot data from Google Sheets.", error);
    return {
      status: "ERROR",
      message: "Inventory data could not be loaded. Confirm the Inventory_Tracker and Orders sheets are available and the Sheets connection is configured.",
    };
  }
}

async function getCachedTakaDetails(itemCode: string, colour: string): Promise<TakaDetailsResult> {
  "use cache";
  cacheLife("minutes");
  cacheTag(INVENTORY_PIVOT_CACHE_TAG);
  cacheTag(INVENTORY_CACHE_TAG);

  const [inventoryRows] = await readSheetRanges(["Inventory_Tracker!A1:L"]);
  return buildTakaDetails(inventoryRows, itemCode, colour);
}

export async function loadTakaDetails(
  itemCode: string,
  colour = "",
): Promise<TakaDetailsResult> {
  if (!itemCode.trim()) {
    return { status: "ERROR", message: "Item Code is required to load Taka details." };
  }

  try {
    return await getCachedTakaDetails(itemCode, colour);
  } catch (error) {
    console.error("Could not load Taka details from Google Sheets.", error);
    return {
      status: "ERROR",
      message: "Taka details could not be loaded. Confirm the Inventory_Tracker sheet is available and the Sheets connection is configured.",
    };
  }
}
