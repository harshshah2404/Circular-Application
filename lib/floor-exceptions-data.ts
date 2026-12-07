import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import type { AccessContext } from "@/lib/access-control";
import { batchGetRanges_ } from "@/lib/sheets";
import { readReferenceMaps_ } from "@/lib/greige-reference";
import type { FloorExceptionBootstrap } from "@/lib/floor-exceptions-types";

export const FLOOR_EXCEPTIONS_CACHE_TAG = "floor-exceptions";

async function getCachedFloorExceptionBootstrap(): Promise<FloorExceptionBootstrap> {
  "use cache";
  cacheLife("minutes");
  cacheTag(FLOOR_EXCEPTIONS_CACHE_TAG);

  const [reference, [inventoryRows]] = await Promise.all([
    readReferenceMaps_(),
    batchGetRanges_(["Inventory_Tracker!A1:K"]),
  ]);
  const mills = new Set<string>(["CHINCO SILK MILLS"]);
  const qualities = new Set(reference.qualities);

  for (let index = 1; index < inventoryRows.length; index += 1) {
    const row = inventoryRows[index];
    const mill = String(row[9] || row[6] || "").trim();
    const quality = String(row[1] ?? "").trim();
    if (mill && !/^\d+$/.test(mill) && !mill.startsWith("C")) mills.add(mill);
    if (quality && !/\bgreige\b/i.test(quality)) qualities.add(quality);
  }

  return {
    status: "SUCCESS",
    mills: [...mills].sort((first, second) => first.localeCompare(second)),
    qualities: [...qualities].sort((first, second) => first.localeCompare(second)),
    parties: reference.parties,
  };
}

export async function loadFloorExceptionBootstrap(
  context: AccessContext,
): Promise<FloorExceptionBootstrap> {
  if (!context.isAuthenticated || context.role === "Unauthorized") {
    return {
      status: "ERROR",
      message: context.accessControlError
        ? "Access roles could not be loaded. Check the Sheets connection and try again."
        : "Access denied: this account is not listed in Access_Control.",
      mills: [],
      qualities: [],
      parties: [],
    };
  }

  try {
    return await getCachedFloorExceptionBootstrap();
  } catch (error) {
    console.error("Could not load Floor Exceptions reference data.", error);
    return {
      status: "ERROR",
      message: "Floor Exceptions lists could not be loaded. Confirm the Reference and Inventory_Tracker sheets are available.",
      mills: [],
      qualities: [],
      parties: [],
    };
  }
}
