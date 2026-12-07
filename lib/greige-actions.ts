"use server";

import { revalidatePath } from "next/cache";
import { getGoogleSheetsConnection } from "@/lib/google-sheets";
import { requireRole } from "@/lib/access-control";
import { invalidateGreigeCaches_ } from "@/lib/cache";
import { fmtDate_, normalizeLotNo_, num_, round2_ } from "@/lib/helpers";
import { readReferenceMaps_, resolveFinishedQuality_ } from "@/lib/greige-reference";
import { buildAuthBootstrap_ } from "@/lib/greige-data";
import type {
  CreateWeaverPOPayload,
  GreigeActionResponse,
  GreigeBootstrap,
  SubmitGreigePayload,
} from "@/lib/greige-types";

export async function refreshGreigeData(): Promise<GreigeBootstrap> {
  await requireRole(["Admin", "Management"]);
  invalidateGreigeCaches_();
  revalidatePath("/greige");
  return buildAuthBootstrap_();
}

export async function createWeaverPO(payload: CreateWeaverPOPayload): Promise<GreigeActionResponse> {
  await requireRole(["Admin", "Management"]);

  const weaver = String(payload.weaver ?? "").trim().toUpperCase();
  const greigeQuality = String(payload.greigeQuality ?? "").trim();
  const orderedQty = round2_(num_(payload.orderedQty));
  const rate = round2_(num_(payload.rate));
  if (!weaver || !greigeQuality || orderedQty <= 0 || rate <= 0) {
    return { status: "ERROR", message: "Please provide Weaver Name, Greige Quality, Ordered Qty (>0), and Agreed Rate (>0)." };
  }

  try {
    const { sheets, spreadsheetId } = getGoogleSheetsConnection();
    const existing = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "RM_PO_Ledger!A1:I",
      valueRenderOption: "UNFORMATTED_VALUE",
    });
    const rows = existing.data.values ?? [];
    let maxPo = 1000;
    const requestedPo = String(payload.poNum ?? "").trim().toUpperCase();
    for (let index = 1; index < rows.length; index += 1) {
      const existingPo = String(rows[index][1] ?? "").trim().toUpperCase();
      if (requestedPo && existingPo === requestedPo) {
        return { status: "ERROR", message: `PO Number ${requestedPo} already exists in RM_PO_Ledger.` };
      }
      const sequence = existingPo.match(/(\d+)/);
      if (sequence) maxPo = Math.max(maxPo, Number.parseInt(sequence[1], 10));
    }
    const poNum = requestedPo || `PO-${maxPo + 1}`;
    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: "RM_PO_Ledger!A:I",
      valueInputOption: "USER_ENTERED",
      insertDataOption: "INSERT_ROWS",
      requestBody: {
        values: [[fmtDate_(payload.date ?? new Date()), poNum, weaver, greigeQuality, orderedQty, rate, 0, orderedQty, "Open"]],
      },
    });
    invalidateGreigeCaches_();
    revalidatePath("/greige");
    const refreshed = await buildAuthBootstrap_();
    return {
      status: "SUCCESS",
      message: `Weaver PO ${poNum} (${orderedQty} mtrs of ${greigeQuality}) created in RM_PO_Ledger.`,
      poNum,
      openWeaverPOs: refreshed.openWeaverPOs,
      openMillJobs: refreshed.openMillJobs,
      nextPoNum: refreshed.nextPoNum,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown Google Sheets write error.";
    return { status: "ERROR", message: `Could not create Weaver PO: ${message}` };
  }
}

export async function submitGreige(payload: SubmitGreigePayload): Promise<GreigeActionResponse> {
  await requireRole(["Admin", "Management"]);

  const poNum = String(payload.poNum ?? "").trim();
  const invoice = String(payload.invoice ?? "").trim();
  const mtrs = round2_(num_(payload.mtrs));
  const mill = String(payload.mill ?? "").trim();
  const dyeingRate = round2_(num_(payload.dyeingRate));
  const fgLotNo = String(payload.fgLotNo ?? "").trim();
  if (!poNum || !invoice || mtrs <= 0 || !mill || dyeingRate < 0 || !fgLotNo) {
    return { status: "ERROR", message: "Please complete all required Greige Intake & Mill Issue fields." };
  }

  try {
    const { sheets, spreadsheetId } = getGoogleSheetsConnection();
    const poRead = await sheets.spreadsheets.values.get({ spreadsheetId, range: "RM_PO_Ledger!A1:I" });
    const poRows = poRead.data.values ?? [];
    let poRowIndex = -1;
    let poData: unknown[] | undefined;
    for (let index = 1; index < poRows.length; index += 1) {
      if (String(poRows[index][1] ?? "").trim() === poNum) {
        poRowIndex = index + 1;
        poData = poRows[index];
        break;
      }
    }
    if (poRowIndex === -1 || !poData) {
      return { status: "ERROR", message: `Weaver PO ${poNum} was not found in RM_PO_Ledger.` };
    }

    const orderedQty = num_(poData[4]);
    const previousReceived = num_(poData[6]);
    const currentBalance = poData[7] !== "" && poData[7] !== null && poData[7] !== undefined
      ? num_(poData[7])
      : Math.max(0, orderedQty - previousReceived);
    const maxAllowed = round2_(currentBalance * 1.05);
    if (mtrs > maxAllowed) {
      return {
        status: "ERROR",
        message: `Billed meters (${mtrs}m) exceed PO pending balance (${round2_(currentBalance)}m) beyond the 5% tolerance (${maxAllowed}m).`,
      };
    }

    const weaver = String(payload.weaver ?? poData[2] ?? "").trim();
    const greigeQuality = String(payload.quality ?? poData[3] ?? "").trim();
    const rmRate = round2_(num_(payload.rate ?? poData[5]));
    const reference = await readReferenceMaps_();
    const expectedFg = resolveFinishedQuality_(reference, payload.expectedFg || greigeQuality);
    const inDate = fmtDate_(payload.date ?? new Date());

    const rmRead = await sheets.spreadsheets.values.get({ spreadsheetId, range: "RM_Tracker!A1:I" });
    const rmRows = rmRead.data.values ?? [];
    let maxRm = 1000;
    for (let index = 1; index < rmRows.length; index += 1) {
      const sequence = String(rmRows[index][1] ?? "").match(/(\d+)/);
      if (sequence) maxRm = Math.max(maxRm, Number.parseInt(sequence[1], 10));
    }
    const rmLotId = `RM-${maxRm + 1}`;
    const totalInvoiceValue = round2_(mtrs * rmRate);

    try {
      await sheets.spreadsheets.values.append({
        spreadsheetId,
        range: "RM_Tracker!A:I",
        valueInputOption: "USER_ENTERED",
        insertDataOption: "INSERT_ROWS",
        requestBody: { values: [[inDate, rmLotId, weaver, greigeQuality, mtrs, rmRate, totalInvoiceValue, invoice, poNum]] },
      });
    } catch (error) {
      return { status: "PARTIAL_SUCCESS", completedStep: undefined, rmLotId, message: `Step 1 failed while appending RM_Tracker: ${error instanceof Error ? error.message : "Unknown write error."}` };
    }

    const newReceived = round2_(previousReceived + mtrs);
    const newBalance = Math.max(0, round2_(orderedQty - newReceived));
    const newStatus = newBalance <= 0.01 ? "Complete" : "Open";
    try {
      await sheets.spreadsheets.values.update({
        spreadsheetId,
        range: `RM_PO_Ledger!G${poRowIndex}:I${poRowIndex}`,
        valueInputOption: "USER_ENTERED",
        requestBody: { values: [[newReceived, newBalance, newStatus]] },
      });
    } catch (error) {
      return {
        status: "PARTIAL_SUCCESS",
        completedStep: "RM_TRACKER_APPEND",
        rmLotId,
        message: `RM lot ${rmLotId} was appended, but Step 2 failed updating RM_PO_Ledger: ${error instanceof Error ? error.message : "Unknown write error."}`,
      };
    }

    const normalizedFgLot = normalizeLotNo_(fgLotNo);
    try {
      await sheets.spreadsheets.values.append({
        spreadsheetId,
        range: "Job_Work_Ledger!A:I",
        valueInputOption: "USER_ENTERED",
        insertDataOption: "INSERT_ROWS",
        requestBody: { values: [[inDate, mill, rmLotId, mtrs, expectedFg, dyeingRate, normalizedFgLot, "Pending", ""]] },
      });
    } catch (error) {
      return {
        status: "PARTIAL_SUCCESS",
        completedStep: "PO_LEDGER_UPDATE",
        rmLotId,
        fgLotNo: normalizedFgLot,
        message: `RM lot ${rmLotId} and PO balance were updated, but Step 3 failed appending Job_Work_Ledger: ${error instanceof Error ? error.message : "Unknown write error."}`,
      };
    }

    invalidateGreigeCaches_();
    revalidatePath("/greige");
    const refreshed = await buildAuthBootstrap_();
    return {
      status: "SUCCESS",
      message: `Logged ${rmLotId} (${mtrs}m from ${weaver}) and issued to ${mill} under FG Lot ${normalizedFgLot}.`,
      rmLotId,
      fgLotNo: normalizedFgLot,
      openWeaverPOs: refreshed.openWeaverPOs,
      openMillJobs: refreshed.openMillJobs,
      nextPoNum: refreshed.nextPoNum,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown Google Sheets write error.";
    return { status: "ERROR", message: `Could not submit Greige Intake: ${message}` };
  }
}
