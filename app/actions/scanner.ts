"use server";

import { revalidatePath, revalidateTag, updateTag } from "next/cache";
import { requireRole } from "@/lib/access-control";
import { INVENTORY_CACHE_TAG, INVENTORY_PIVOT_CACHE_TAG } from "@/lib/inventory-pivot-data";
import { loadScannerData, SCANNER_CACHE_TAG } from "@/lib/scanner-data";
import {
  handleDiscardOrderLine_,
  handleLookupRoll_,
  handleLookupRollsBatch_,
  handleGenerateDispatchSlip_,
  handleProcessAllotted_,
  handleProcessOrderBatch_,
  handleScanOrderCut_,
  reloadScannerData,
  type DiscardOrderLinePayload,
  type GenerateDispatchSlipPayload,
  type ProcessAllottedPayload,
  type ProcessOrderBatchPayload,
  type ScanOrderCutPayload,
} from "@/lib/scanner-operations";
import type {
  LookupRollResult,
  LookupRollsBatchResult,
  GenerateDispatchSlipResult,
  ProcessAllottedResult,
  ProcessBatchActionResult,
  ScanOrderCutActionResult,
  ScannerDataResult,
  ScannerMutationResult,
} from "@/lib/scanner-types";

const SCANNER_ROLES = ["Admin", "Management", "Floor"] as const;

function invalidateScannerCaches(): void {
  for (const tag of [SCANNER_CACHE_TAG, INVENTORY_PIVOT_CACHE_TAG, INVENTORY_CACHE_TAG]) {
    updateTag(tag);
    revalidateTag(tag, "max");
  }
  revalidatePath("/scanner");
  revalidatePath("/");
  revalidatePath("/fginward");
}

async function getRefreshedScannerData(role: string): Promise<ScannerDataResult> {
  try {
    return await reloadScannerData(role);
  } catch (error) {
    console.error("Could not refresh Scanner data after an action.", error);
    return {
      status: "ERROR",
      message: "The action completed, but refreshed Scanner data could not be loaded. Use Sync to retry.",
    };
  }
}

export async function refreshScannerDataAction(): Promise<ScannerDataResult> {
  const context = await requireRole([...SCANNER_ROLES]);
  try {
    updateTag(SCANNER_CACHE_TAG);
    revalidateTag(SCANNER_CACHE_TAG, "max");
    revalidatePath("/scanner");
    return await loadScannerData(context.role);
  } catch (error) {
    console.error("Could not refresh Scanner data.", error);
    return {
      status: "ERROR",
      message: "Scanner data could not be refreshed. Check the Sheets connection and try again.",
    };
  }
}

export async function lookupRollAction(barcode: string): Promise<LookupRollResult> {
  await requireRole([...SCANNER_ROLES]);
  try {
    return await handleLookupRoll_(barcode);
  } catch (error) {
    console.error("Roll lookup failed.", error);
    return { status: "ERROR", message: "Roll details could not be loaded. Check the Sheets connection and try again." };
  }
}

export async function lookupRollsBatchAction(barcodes: string[]): Promise<LookupRollsBatchResult> {
  await requireRole([...SCANNER_ROLES]);
  if (!Array.isArray(barcodes)) {
    return { status: "ERROR", message: "A list of roll barcodes is required." };
  }
  try {
    return await handleLookupRollsBatch_(barcodes);
  } catch (error) {
    console.error("Batch roll lookup failed.", error);
    return { status: "ERROR", message: "Roll details could not be loaded. Check the Sheets connection and try again." };
  }
}

export async function scanOrderCutAction(payload: ScanOrderCutPayload): Promise<ScanOrderCutActionResult> {
  const context = await requireRole([...SCANNER_ROLES]);
  let result: Awaited<ReturnType<typeof handleScanOrderCut_>>;
  try {
    result = await handleScanOrderCut_(payload);
    if (result.status === "SUCCESS" || result.status === "PARTIAL_SUCCESS") invalidateScannerCaches();
  } catch (error) {
    console.error("Could not stage order cut.", error);
    invalidateScannerCaches();
    result = { status: "ERROR", message: "The cut could not be staged. Check the Sheets connection and refresh before retrying." };
  }
  return { ...result, scannerData: await getRefreshedScannerData(context.role) };
}

export async function discardOrderLineAction(
  payload: DiscardOrderLinePayload,
): Promise<ScannerMutationResult> {
  const context = await requireRole([...SCANNER_ROLES]);
  let result: Awaited<ReturnType<typeof handleDiscardOrderLine_>>;
  try {
    result = await handleDiscardOrderLine_(payload);
    if (result.status === "SUCCESS") invalidateScannerCaches();
  } catch (error) {
    console.error("Could not discard or undo the order line.", error);
    invalidateScannerCaches();
    result = { status: "ERROR", message: "The order line could not be updated. Check the Sheets connection and refresh before retrying." };
  }
  return { ...result, scannerData: await getRefreshedScannerData(context.role) };
}

export async function processOrderBatchAction(
  payload: ProcessOrderBatchPayload,
): Promise<ProcessBatchActionResult> {
  const context = await requireRole([...SCANNER_ROLES]);
  let result: Awaited<ReturnType<typeof handleProcessOrderBatch_>>;
  try {
    result = await handleProcessOrderBatch_(payload);
    if (result.status === "SUCCESS") invalidateScannerCaches();
  } catch (error) {
    console.error("Could not commit order batch.", error);
    invalidateScannerCaches();
    result = { status: "ERROR", message: "The batch could not be committed. Check the Sheets connection and refresh before retrying." };
  }
  return { ...result, scannerData: await getRefreshedScannerData(context.role) };
}

export async function processAllottedAction(
  payload: ProcessAllottedPayload,
): Promise<ProcessAllottedResult> {
  const context = await requireRole([...SCANNER_ROLES]);
  let result: Awaited<ReturnType<typeof handleProcessAllotted_>>;
  try {
    result = await handleProcessAllotted_(payload);
    if (result.status === "SUCCESS") invalidateScannerCaches();
  } catch (error) {
    console.error("Could not process Allotted Orders actions.", error);
    invalidateScannerCaches();
    result = {
      status: "ERROR",
      message: "Allotted Orders could not be processed. Check the Sheets connection and refresh before retrying.",
      puthaStickers: [],
    };
  }
  return { ...result, scannerData: await getRefreshedScannerData(context.role) };
}

export async function generateDispatchSlipAction(
  payload: GenerateDispatchSlipPayload,
): Promise<GenerateDispatchSlipResult> {
  const context = await requireRole([...SCANNER_ROLES]);
  let result: Awaited<ReturnType<typeof handleGenerateDispatchSlip_>>;
  try {
    result = await handleGenerateDispatchSlip_(payload);
    if (result.status === "SUCCESS") invalidateScannerCaches();
  } catch (error) {
    console.error("Could not generate Dispatch Slips.", error);
    invalidateScannerCaches();
    result = {
      status: "ERROR",
      message: "Dispatch Slips could not be generated. Check the Sheets connection and refresh before retrying.",
      slips: [],
    };
  }
  return { ...result, scannerData: await getRefreshedScannerData(context.role) };
}

export type {
  DiscardOrderLinePayload,
  GenerateDispatchSlipPayload,
  ProcessAllottedPayload,
  ProcessOrderBatchPayload,
  ScanOrderCutPayload,
};
