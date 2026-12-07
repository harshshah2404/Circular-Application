"use server";

import { updateTag } from "next/cache";
import { requireRole } from "@/lib/access-control";
import {
  INVENTORY_PIVOT_CACHE_TAG,
  loadTakaDetails,
} from "@/lib/inventory-pivot-data";
import type { PivotError, TakaDetailsResult } from "@/lib/inventory-pivot";

export async function refreshInventoryPivot(): Promise<{ status: "SUCCESS" } | PivotError> {
  await requireRole(["Admin", "Management", "Floor"]);
  try {
    updateTag(INVENTORY_PIVOT_CACHE_TAG);
    return { status: "SUCCESS" };
  } catch (error) {
    console.error("Could not refresh inventory pivot cache.", error);
    return {
      status: "ERROR",
      message: "The inventory refresh could not be started. Please try again.",
    };
  }
}

export async function getTakaDetails(
  itemCode: string,
  colour = "",
): Promise<TakaDetailsResult> {
  await requireRole(["Admin", "Management", "Floor"]);
  return loadTakaDetails(itemCode, colour);
}
