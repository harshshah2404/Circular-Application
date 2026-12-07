"use server";

import { revalidatePath, revalidateTag, updateTag } from "next/cache";
import { requireRole } from "@/lib/access-control";
import {
  FLOOR_EXCEPTIONS_CACHE_TAG,
  loadFloorExceptionBootstrap,
} from "@/lib/floor-exceptions-data";
import { INVENTORY_CACHE_TAG, INVENTORY_PIVOT_CACHE_TAG } from "@/lib/inventory-pivot-data";
import { SCANNER_CACHE_TAG } from "@/lib/scanner-data";
import {
  handleProcessFent_,
  handleSendToRefinish_,
  handleSubmitCustomerReturn_,
} from "@/lib/floor-exceptions-operations";
import type {
  CustomerReturnPayload,
  FloorExceptionBootstrap,
  FloorExceptionResult,
  ProcessFentPayload,
  SendToRefinishPayload,
} from "@/lib/floor-exceptions-types";

const FLOOR_EXCEPTION_ROLES = ["Admin", "Management", "Floor"] as const;

function invalidateFloorExceptionCaches(): void {
  for (const tag of [
    FLOOR_EXCEPTIONS_CACHE_TAG,
    INVENTORY_CACHE_TAG,
    SCANNER_CACHE_TAG,
    INVENTORY_PIVOT_CACHE_TAG,
  ]) {
    updateTag(tag);
    revalidateTag(tag, "max");
  }
  revalidatePath("/scanner");
  revalidatePath("/");
}

function logFailure(label: string, error: unknown): string {
  console.error(label, error);
  return error instanceof Error
    ? error.message
    : "The action failed. Check the Sheets connection and try again.";
}

async function runFloorException(
  label: string,
  operation: () => Promise<FloorExceptionResult>,
): Promise<FloorExceptionResult> {
  await requireRole([...FLOOR_EXCEPTION_ROLES]);
  try {
    const result = await operation();
    if (result.status === "SUCCESS") invalidateFloorExceptionCaches();
    return result;
  } catch (error) {
    const message = logFailure(label, error);
    invalidateFloorExceptionCaches();
    return { status: "ERROR", message, stickers: [] };
  }
}

export async function processFentAction(
  payload: ProcessFentPayload,
): Promise<FloorExceptionResult> {
  return runFloorException("Could not process Fent.", () => handleProcessFent_(payload));
}

export async function sendToRefinishAction(
  payload: SendToRefinishPayload,
): Promise<Omit<FloorExceptionResult, "stickers">> {
  await requireRole([...FLOOR_EXCEPTION_ROLES]);
  try {
    const result = await handleSendToRefinish_(payload);
    if (result.status === "SUCCESS") invalidateFloorExceptionCaches();
    return { status: result.status, message: result.message };
  } catch (error) {
    const message = logFailure("Could not send roll to Re-Finish.", error);
    invalidateFloorExceptionCaches();
    return { status: "ERROR", message };
  }
}

export async function submitCustomerReturnAction(
  payload: CustomerReturnPayload,
): Promise<FloorExceptionResult> {
  return runFloorException("Could not submit Customer Return.", () => handleSubmitCustomerReturn_(payload));
}

export async function refreshFloorExceptionDataAction(): Promise<FloorExceptionBootstrap> {
  const context = await requireRole([...FLOOR_EXCEPTION_ROLES]);
  try {
    updateTag(FLOOR_EXCEPTIONS_CACHE_TAG);
    revalidateTag(FLOOR_EXCEPTIONS_CACHE_TAG, "max");
    revalidatePath("/scanner");
    return await loadFloorExceptionBootstrap(context);
  } catch (error) {
    return {
      status: "ERROR",
      message: logFailure("Could not refresh Floor Exceptions reference data.", error),
      mills: [],
      qualities: [],
      parties: [],
    };
  }
}
