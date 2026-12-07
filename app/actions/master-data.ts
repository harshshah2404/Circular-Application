"use server";

import { revalidatePath, revalidateTag, updateTag } from "next/cache";
import { requireRole } from "@/lib/access-control";
import { FINISHED_GOODS_CACHE_TAG } from "@/lib/finished-goods-cache";
import { GREIGE_CACHE_TAG, REFERENCE_MAPS_CACHE_TAG } from "@/lib/cache";
import { getGoogleSheetsConnection } from "@/lib/google-sheets";
import { batchGetRanges_ } from "@/lib/sheets";
import { loadMasterDataView_ } from "@/lib/master-data-data";
import { SALES_CACHE_TAG } from "@/lib/sales-cache";
import { SCANNER_CACHE_TAG } from "@/lib/scanner-data";
import type {
  AddPartyPayload,
  AddPartyResult,
  AddQualityPayload,
  AddQualityResult,
  MasterDataViewState,
} from "@/lib/master-data-types";

function invalidateMasterData_(tags: readonly string[], paths: readonly string[]): void {
  for (const tag of tags) {
    updateTag(tag);
    revalidateTag(tag, "max");
  }
  for (const path of paths) revalidatePath(path);
}

function writeErrorMessage_(error: unknown): string {
  if (error instanceof Error && error.message.includes("Reference!A1:K")) {
    return "The Reference sheet is unavailable or could not be read. Confirm that it exists and try again.";
  }
  return "Master data could not be saved. Check the Google Sheets connection and try again.";
}

export async function refreshMasterDataAction(): Promise<MasterDataViewState> {
  await requireRole(["Admin", "Management"]);
  invalidateMasterData_(
    [REFERENCE_MAPS_CACHE_TAG],
    ["/master-data"],
  );
  return loadMasterDataView_();
}

export async function addPartyAction(payload: AddPartyPayload): Promise<AddPartyResult> {
  await requireRole(["Admin", "Management"]);
  const partyName = String(payload?.partyName ?? "").trim().toUpperCase();
  if (!partyName) return { status: "ERROR", message: "Please enter a Party Name." };
  const packType = String(payload?.packType || "Lump").trim();
  const contactNo = String(payload?.contactNo ?? "").trim();

  try {
    const [rows] = await batchGetRanges_(["Reference!A1:K"]);
    let matchingRow: number | undefined;
    let firstEmptyRow: number | undefined;

    for (let index = 2; index < rows.length; index += 1) {
      const existingParty = String(rows[index][3] ?? "").trim();
      if (existingParty.toUpperCase() === partyName) {
        matchingRow = index + 1;
        break;
      }
      if (!existingParty && firstEmptyRow === undefined) firstEmptyRow = index + 1;
    }

    const targetRow = matchingRow ?? firstEmptyRow ?? Math.max(3, rows.length + 1);
    const { sheets, spreadsheetId } = getGoogleSheetsConnection();
    const isUpdate = matchingRow !== undefined;
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: isUpdate
        ? `Reference!E${targetRow}:F${targetRow}`
        : `Reference!D${targetRow}:F${targetRow}`,
      valueInputOption: "RAW",
      requestBody: {
        values: [isUpdate ? [packType, contactNo] : [partyName, packType, contactNo]],
      },
    });

    invalidateMasterData_(
      [REFERENCE_MAPS_CACHE_TAG, SALES_CACHE_TAG, SCANNER_CACHE_TAG],
      ["/master-data", "/sales", "/scanner"],
    );
    const reference = await loadMasterDataView_();
    if (reference.status === "ERROR") {
      return {
        status: "ERROR",
        message: `Party '${partyName}' was saved, but the updated Reference lists could not be loaded. Refresh before retrying.`,
      };
    }
    return {
      status: "SUCCESS",
      message: isUpdate
        ? `Updated packing preference (${packType}) for existing Party '${partyName}' in Reference.`
        : `Added Party '${partyName}' (${packType}) to Reference master.`,
      parties: reference.parties,
      partyPackMap: reference.partyPackMap,
    };
  } catch (error) {
    console.error("Could not save Party master data.", error);
    return { status: "ERROR", message: writeErrorMessage_(error) };
  }
}

export async function addQualityAction(payload: AddQualityPayload): Promise<AddQualityResult> {
  await requireRole(["Admin", "Management"]);
  const finishedQuality = String(payload?.finishedQuality ?? "").trim();
  const merchantName = String(payload?.merchantName ?? "").trim().toUpperCase();
  const greigeQuality = String(payload?.greigeQuality ?? "").trim();
  if (!finishedQuality) {
    return { status: "ERROR", message: "Please enter the Finished Quality (Item Code)." };
  }

  try {
    const [rows] = await batchGetRanges_(["Reference!A1:K"]);
    let existingQualityRow: number | undefined;
    let firstEmptyQualityRow: number | undefined;

    for (let index = 2; index < rows.length; index += 1) {
      const quality = String(rows[index][1] ?? "").trim();
      if (quality && quality.toUpperCase() === finishedQuality.toUpperCase()) {
        existingQualityRow = index + 1;
        break;
      }
      if (!quality && firstEmptyQualityRow === undefined) firstEmptyQualityRow = index + 1;
    }
    const qualityRow = existingQualityRow
      ?? firstEmptyQualityRow
      ?? Math.max(3, rows.length + 1);

    const { sheets, spreadsheetId } = getGoogleSheetsConnection();
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `Reference!A${qualityRow}:B${qualityRow}`,
      valueInputOption: "RAW",
      requestBody: { values: [[merchantName, finishedQuality]] },
    });

    if (greigeQuality) {
      let existingMappingRow: number | undefined;
      let firstEmptyMappingRow: number | undefined;
      for (let index = 2; index < rows.length; index += 1) {
        const greige = String(rows[index][9] ?? "").trim();
        const finished = String(rows[index][10] ?? "").trim();
        if (
          greige.toUpperCase() === greigeQuality.toUpperCase()
          && finished.toUpperCase() === finishedQuality.toUpperCase()
        ) {
          existingMappingRow = index + 1;
          break;
        }
        if (!greige && !finished && firstEmptyMappingRow === undefined) {
          firstEmptyMappingRow = index + 1;
        }
      }
      const mappingRow = existingMappingRow
        ?? firstEmptyMappingRow
        ?? Math.max(3, rows.length + 1);
      await sheets.spreadsheets.values.update({
        spreadsheetId,
        range: `Reference!J${mappingRow}:K${mappingRow}`,
        valueInputOption: "RAW",
        requestBody: { values: [[greigeQuality, finishedQuality]] },
      });
    }

    invalidateMasterData_(
      [REFERENCE_MAPS_CACHE_TAG, GREIGE_CACHE_TAG, FINISHED_GOODS_CACHE_TAG],
      ["/master-data", "/greige", "/fginward"],
    );
    const reference = await loadMasterDataView_();
    if (reference.status === "ERROR") {
      return {
        status: "ERROR",
        message: `Quality '${finishedQuality}' was saved, but the updated Reference lists could not be loaded. Refresh before retrying.`,
      };
    }
    return {
      status: "SUCCESS",
      message: `Saved Quality '${finishedQuality}'${merchantName ? ` (Merchant: ${merchantName})` : ""}${greigeQuality ? ` mapped from '${greigeQuality}'` : ""} in Reference.`,
      qualities: reference.qualities,
      greigeQualities: reference.greigeQualities,
      merchantMap: reference.merchantMap,
    };
  } catch (error) {
    console.error("Could not save Quality master data.", error);
    return { status: "ERROR", message: writeErrorMessage_(error) };
  }
}
