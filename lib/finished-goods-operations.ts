import "server-only";
import { getGoogleSheetsConnection } from "@/lib/google-sheets";
import { batchGetRanges_ } from "@/lib/sheets";
import {
  fmtDate_,
  normalizeColourCode_,
  normalizeLotNo_,
  normalizeTakaNo_,
  num_,
  round2_,
} from "@/lib/helpers";
import { readReferenceMaps_, resolveFinishedQuality_ } from "@/lib/greige-reference";
import {
  buildTakaSticker_,
  calculateMillJobReceipt_,
  findPendingMillJob_,
  getNextTakaSequenceForLot_,
  makeDirectInventoryRow,
  parseColourTakaSplits_,
  parseDirectLengths_,
  totalSplitMeters,
} from "@/lib/finished-goods-logic";
import type { SheetRow } from "@/lib/helpers";
import type {
  FinishedGoodsActionResponse,
  FinishedGoodsReference,
  MatchedMillJob,
  DirectFGRowInput,
  SubmitDirectFGPayload,
  SubmitFGPayload,
  TakaSplit,
  TakaSticker,
} from "@/lib/finished-goods-types";
import type { PendingMillJob } from "@/lib/finished-goods-logic";

type GoogleSheets = ReturnType<typeof getGoogleSheetsConnection>["sheets"];
type JobWorkPayload = {
  mill?: string;
  billNo?: string;
  date?: string;
  fgQuality?: string;
  itemCode?: string;
  fgLotNo?: string;
  lotNo?: string;
};

interface SheetState {
  rmRows: SheetRow[];
  jobRows: SheetRow[];
  inventoryRows: SheetRow[];
}

interface SettlementResult {
  rmLotId: string;
  lotNo: string;
  jobClosed: boolean;
  retainedPendingMtrs: number;
  message: string;
  stickers: TakaSticker[];
  shrinkagePct: number;
  landedCost: number;
}

async function loadSheetState(): Promise<SheetState> {
  const [rmRows, jobRows, inventoryRows] = await batchGetRanges_([
    "RM_Tracker!A1:I",
    "Job_Work_Ledger!A1:I",
    "Inventory_Tracker!A1:K",
  ]);
  return { rmRows, jobRows, inventoryRows };
}

async function appendRows(
  sheets: GoogleSheets,
  spreadsheetId: string,
  range: string,
  rows: unknown[][],
): Promise<void> {
  if (!rows.length) return;
  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range,
    valueInputOption: "USER_ENTERED",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: rows },
  });
}

async function settleMillJobReceipt_(
  sheets: GoogleSheets,
  spreadsheetId: string,
  state: SheetState,
  matchedJob: PendingMillJob,
  payload: JobWorkPayload,
  splits: readonly TakaSplit[],
  reference: FinishedGoodsReference,
  autoMatchedFromDirect: boolean,
): Promise<SettlementResult> {
  const row = matchedJob.row;
  const rmLotId = matchedJob.rmLotId;
  const millName = String(payload.mill || row[1] || "").trim();
  let pendingBefore = round2_(num_(row[3]));
  const fgQuality = resolveFinishedQuality_(reference, payload.fgQuality || payload.itemCode || row[4]);
  const dyeingRate = round2_(num_(row[5]));
  const lotNo = normalizeLotNo_(payload.fgLotNo || payload.lotNo || row[6]);
  const billNo = String(payload.billNo || "PENDING-BILL").trim();
  const billDate = fmtDate_(payload.date || new Date(), "dd-MMM-yyyy");

  let rmRate = 0;
  let originalGreigeMtrs = pendingBefore;
  for (let index = 1; index < state.rmRows.length; index += 1) {
    const rmRow = state.rmRows[index];
    if (String(rmRow[1] ?? "").trim().toUpperCase() !== rmLotId.toUpperCase()) continue;
    rmRate = round2_(num_(rmRow[5]));
    const billedOriginal = round2_(num_(rmRow[4]));
    if (billedOriginal > 0) originalGreigeMtrs = billedOriginal;
    if (!pendingBefore) pendingBefore = originalGreigeMtrs;
    break;
  }

  const totalFgMtrs = totalSplitMeters(splits);
  const calculation = calculateMillJobReceipt_({
    originalGreigeMtrs,
    pendingBefore,
    totalFgMtrs,
    rmRate,
    dyeingRate,
  });
  const {
    remainingAfter,
    closesJob,
    shrinkagePct,
    effectiveRmCost,
    landedCost,
  } = calculation;
  const startSequence = getNextTakaSequenceForLot_(state.inventoryRows, lotNo);
  const inventoryRows: unknown[][] = [];
  const takaRows: unknown[][] = [];
  const stickers: TakaSticker[] = [];

  splits.forEach((split, index) => {
    const sequence = startSequence + index + 1;
    const takaNo = normalizeTakaNo_(sequence);
    const barcode = `${lotNo}${takaNo}${split.colour}`;
    inventoryRows.push([
      barcode, fgQuality, split.colour, split.mtrs, lotNo, takaNo,
      split.colour.replace(/^C/i, ""), lotNo.replace(/^L/i, ""), sequence,
      millName, billNo, billDate, "", "", rmLotId, effectiveRmCost, dyeingRate, landedCost,
    ]);
    takaRows.push([
      barcode, fgQuality, millName, lotNo, takaNo, split.colour, split.mtrs, split.mtrs,
    ]);
    stickers.push(buildTakaSticker_(
      barcode, fgQuality, lotNo, takaNo, split.colour, split.mtrs, millName, billNo,
    ));
  });

  await appendRows(sheets, spreadsheetId, "Inventory_Tracker!A:R", inventoryRows);
  await appendRows(sheets, spreadsheetId, "Taka_Tracker!A:H", takaRows);

  const previousBarcodes = String(row[8] ?? "").trim();
  const barcodeList = stickers.map((sticker) => sticker.barcode);
  const combinedBarcodes = previousBarcodes
    ? `${previousBarcodes}, ${barcodeList.join(", ")}`
    : barcodeList.join(", ");
  const updatedRow = [...row];
  updatedRow[3] = closesJob ? originalGreigeMtrs : remainingAfter;
  updatedRow[7] = closesJob ? "Received" : "Pending";
  updatedRow[8] = combinedBarcodes;
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: {
      valueInputOption: "USER_ENTERED",
      data: [
        { range: `Job_Work_Ledger!D${matchedJob.rowIndex}`, values: [[updatedRow[3]]] },
        { range: `Job_Work_Ledger!H${matchedJob.rowIndex}:I${matchedJob.rowIndex}`, values: [[updatedRow[7], updatedRow[8]]] },
      ],
    },
  });
  state.jobRows[matchedJob.rowIndex - 1] = updatedRow;
  state.inventoryRows.push(...inventoryRows);

  const prefix = autoMatchedFromDirect
    ? `Auto-linked Lot ${lotNo} to Mill Order ${rmLotId} (${millName}): `
    : "";
  const note = closesJob
    ? `Mill Job closed (Shrinkage ${shrinkagePct}% <= 3% limit) | Landed Cost: ₹${landedCost}/m.`
    : `Retained ${remainingAfter}m pending with ${millName} against ${rmLotId} / ${lotNo} (shortfall exceeds 3% shrinkage allowance) | Provisional Landed Cost: ₹${landedCost}/m.`;
  return {
    rmLotId,
    lotNo,
    jobClosed: closesJob,
    retainedPendingMtrs: closesJob ? 0 : remainingAfter,
    message: `${prefix}Inwarded ${stickers.length} Takas (${totalFgMtrs}m) under Lot ${lotNo} (${fgQuality}). ${note}`,
    stickers,
    shrinkagePct,
    landedCost,
  };
}

export async function submitFinishedGoods(
  payload: SubmitFGPayload,
): Promise<FinishedGoodsActionResponse> {
  let splits: TakaSplit[];
  try {
    splits = parseColourTakaSplits_(payload.splits);
  } catch (error) {
    return { status: "ERROR", message: errorMessage(error) };
  }
  const rmLotId = String(payload.rmLotId ?? "").trim();
  const requestedFgLot = String(payload.fgLotNo ?? "").trim();
  const billNo = String(payload.billNo ?? "").trim();
  if ((!rmLotId && !requestedFgLot) || !billNo) {
    return { status: "ERROR", message: "Please select an Open Mill Job (RM Lot) and enter the Mill Bill / Challan No." };
  }

  const reference = await readReferenceMaps_();
  const state = await loadSheetState();
  const matched = findPendingMillJob_(state.jobRows, rmLotId, requestedFgLot);
  if (!matched) {
    return { status: "ERROR", message: `Pending Mill Job for ${rmLotId || requestedFgLot} was not found in Job_Work_Ledger.` };
  }
  const { sheets, spreadsheetId } = getGoogleSheetsConnection();
  const settled = await settleMillJobReceipt_(
    sheets,
    spreadsheetId,
    state,
    matched,
    payload,
    splits,
    reference,
    false,
  );
  return {
    status: "SUCCESS",
    matchedMillJob: true,
    rmLotId: settled.rmLotId,
    jobClosed: settled.jobClosed,
    retainedPendingMtrs: settled.retainedPendingMtrs,
    message: settled.message,
    stickers: settled.stickers,
    shrinkagePct: settled.shrinkagePct,
    landedCost: settled.landedCost,
  };
}

interface DirectLotGroup {
  lotNo: string;
  rawLot: string;
  itemCode: string;
  splits: TakaSplit[];
}

function isBlankDirectRow(row: DirectFGRowInput | null | undefined): boolean {
  return !String(row?.lotNo ?? "").trim()
    && !String(row?.colour ?? "").trim()
    && !String(row?.lengths ?? "").trim()
    && !String(row?.itemCode ?? "").trim();
}

export async function submitDirectFinishedGoods(
  payload: SubmitDirectFGPayload,
): Promise<FinishedGoodsActionResponse> {
  const reference = await readReferenceMaps_();
  const { sheets, spreadsheetId } = getGoogleSheetsConnection();

  if (Array.isArray(payload.rows) && payload.rows.length > 0) {
    const mill = String(payload.mill ?? "").trim();
    const billNo = String(payload.billNo ?? "").trim();
    const billDate = fmtDate_(payload.date || new Date(), "dd-MMM-yyyy");
    const purchaseRate = round2_(num_(payload.rate));
    const groups = new Map<string, DirectLotGroup>();

    for (let index = 0; index < payload.rows.length; index += 1) {
      const input = payload.rows[index];
      if (isBlankDirectRow(input)) continue;
      const rawLot = String(input.lotNo ?? "").trim();
      const colourRaw = String(input.colour ?? "").trim();
      const lengthsRaw = String(input.lengths ?? "").trim();
      const itemRaw = String(input.itemCode ?? "").trim();
      if (!rawLot) return { status: "ERROR", message: `Row ${index + 1}: Please enter a Lot No.` };
      if (!colourRaw) return { status: "ERROR", message: `Row ${index + 1}: Please enter a Colour / Shade.` };
      if (!lengthsRaw) return { status: "ERROR", message: `Row ${index + 1}: Please enter comma-separated Lengths (Mtrs).` };
      const lotNo = normalizeLotNo_(rawLot);
      const colour = normalizeColourCode_(colourRaw);
      const itemCode = itemRaw ? resolveFinishedQuality_(reference, itemRaw) : "";
      let splits: TakaSplit[];
      try {
        splits = parseDirectLengths_(lengthsRaw, colour, index + 1);
      } catch (error) {
        return { status: "ERROR", message: errorMessage(error) };
      }
      const group = groups.get(lotNo);
      if (group) {
        if (!group.itemCode && itemCode) group.itemCode = itemCode;
        group.splits.push(...splits);
      } else {
        groups.set(lotNo, { lotNo, rawLot, itemCode, splits });
      }
    }
    if (!groups.size) {
      return { status: "ERROR", message: "Please fill at least one row with Quality, Colour, Lot No, and Lengths." };
    }

    const state = await loadSheetState();
    const stickers: TakaSticker[] = [];
    const matchedJobs: MatchedMillJob[] = [];
    const summaries: string[] = [];
    let totalMtrs = 0;
    const matchedByLot = new Map<string, PendingMillJob | null>();
    for (const group of groups.values()) {
      const matched = findPendingMillJob_(state.jobRows, "", group.rawLot);
      if (!matched && !mill) {
        return { status: "ERROR", message: `Lot ${group.lotNo} is not an Open Mill Job — please enter Mill / Supplier Name in the header.` };
      }
      if (!matched && !group.itemCode) {
        return { status: "ERROR", message: `Lot ${group.lotNo} is not an Open Mill Job — please enter Quality / Item Code.` };
      }
      matchedByLot.set(group.lotNo, matched);
    }

    for (const group of groups.values()) {
      const matched = matchedByLot.get(group.lotNo) ?? null;
      if (matched) {
        const settled = await settleMillJobReceipt_(
          sheets,
          spreadsheetId,
          state,
          matched,
          {
            date: payload.date,
            billNo,
            fgQuality: group.itemCode,
            fgLotNo: group.lotNo,
          },
          group.splits,
          reference,
          true,
        );
        stickers.push(...settled.stickers);
        matchedJobs.push({
          rmLotId: settled.rmLotId,
          lotNo: group.lotNo,
          jobClosed: settled.jobClosed,
          retainedPendingMtrs: settled.retainedPendingMtrs,
        });
        totalMtrs = round2_(totalMtrs + totalSplitMeters(group.splits));
        summaries.push(settled.message);
        continue;
      }

      const startSequence = getNextTakaSequenceForLot_(state.inventoryRows, group.lotNo);
      const inventoryRows: unknown[][] = [];
      const takaRows: unknown[][] = [];
      let groupMeters = 0;
      group.splits.forEach((split, index) => {
        const sequence = startSequence + index + 1;
        const takaNo = normalizeTakaNo_(sequence);
        const barcode = `${group.lotNo}${takaNo}${split.colour}`;
        groupMeters = round2_(groupMeters + split.mtrs);
        totalMtrs = round2_(totalMtrs + split.mtrs);
        inventoryRows.push(makeDirectInventoryRow(
          barcode,
          group.itemCode,
          split,
          group.lotNo,
          takaNo,
          sequence,
          mill,
          billNo,
          billDate,
          purchaseRate,
        ));
        takaRows.push([
          barcode, group.itemCode, mill, group.lotNo, takaNo, split.colour, split.mtrs, split.mtrs,
        ]);
        stickers.push(buildTakaSticker_(
          barcode, group.itemCode, group.lotNo, takaNo, split.colour, split.mtrs, mill, billNo,
        ));
      });
      await appendRows(sheets, spreadsheetId, "Inventory_Tracker!A:R", inventoryRows);
      await appendRows(sheets, spreadsheetId, "Taka_Tracker!A:H", takaRows);
      state.inventoryRows.push(...inventoryRows);
      summaries.push(`Lot ${group.lotNo}: ${group.splits.length} Takas (${groupMeters}m)`);
    }

    return {
      status: "SUCCESS",
      matchedMillJob: matchedJobs.length > 0,
      matchedJobs,
      totalTakas: stickers.length,
      totalMtrs,
      message: `Logged ${stickers.length} Takas (${totalMtrs}m) across ${groups.size} Lot(s). ${summaries.join(" | ")}`,
      stickers,
    };
  }

  const rawLot = String(payload.lotNo ?? "").trim();
  const lotNo = normalizeLotNo_(rawLot);
  let splits: TakaSplit[];
  try {
    splits = parseColourTakaSplits_(String(payload.splits ?? ""));
  } catch (error) {
    return { status: "ERROR", message: errorMessage(error) };
  }
  if (!lotNo) return { status: "ERROR", message: "Please enter the Lot No." };

  const state = await loadSheetState();
  const matched = findPendingMillJob_(state.jobRows, String(payload.rmLotId ?? ""), rawLot);
  if (matched) {
    const settled = await settleMillJobReceipt_(
      sheets,
      spreadsheetId,
      state,
      matched,
      payload,
      splits,
      reference,
      true,
    );
    return {
      status: "SUCCESS",
      matchedMillJob: true,
      rmLotId: settled.rmLotId,
      jobClosed: settled.jobClosed,
      retainedPendingMtrs: settled.retainedPendingMtrs,
      message: settled.message,
      stickers: settled.stickers,
      shrinkagePct: settled.shrinkagePct,
      landedCost: settled.landedCost,
    };
  }

  const itemCode = resolveFinishedQuality_(reference, payload.itemCode);
  const mill = String(payload.mill ?? "").trim();
  const billNo = String(payload.billNo ?? "").trim();
  const billDate = fmtDate_(payload.date || new Date(), "dd-MMM-yyyy");
  const purchaseRate = round2_(num_(payload.rate));
  if (!itemCode || !mill) {
    return {
      status: "ERROR",
      message: `Lot ${lotNo} is not in Pending Mill Jobs — please enter Finished Quality and Mill / Supplier Name for Direct Inward.`,
    };
  }

  const startSequence = getNextTakaSequenceForLot_(state.inventoryRows, lotNo);
  const inventoryRows: unknown[][] = [];
  const takaRows: unknown[][] = [];
  const stickers: TakaSticker[] = [];
  const totalMtrs = totalSplitMeters(splits);
  splits.forEach((split, index) => {
    const sequence = startSequence + index + 1;
    const takaNo = normalizeTakaNo_(sequence);
    const barcode = `${lotNo}${takaNo}${split.colour}`;
    inventoryRows.push(makeDirectInventoryRow(
      barcode, itemCode, split, lotNo, takaNo, sequence, mill, billNo, billDate, purchaseRate,
    ));
    takaRows.push([barcode, itemCode, mill, lotNo, takaNo, split.colour, split.mtrs, split.mtrs]);
    stickers.push(buildTakaSticker_(barcode, itemCode, lotNo, takaNo, split.colour, split.mtrs, mill, billNo));
  });
  await appendRows(sheets, spreadsheetId, "Inventory_Tracker!A:R", inventoryRows);
  await appendRows(sheets, spreadsheetId, "Taka_Tracker!A:H", takaRows);
  return {
    status: "SUCCESS",
    matchedMillJob: false,
    message: `Direct Inward saved: ${stickers.length} Takas (${totalMtrs}m) in Lot ${lotNo}.`,
    stickers,
  };
}

export async function purgeNilInventory(): Promise<{ status: "SUCCESS" | "ERROR"; message: string }> {
  const { sheets, spreadsheetId } = getGoogleSheetsConnection();
  const [rows] = await batchGetRanges_(["Inventory_Tracker!A1:K"]);
  const depletedRows: number[] = [];
  for (let index = 1; index < rows.length; index += 1) {
    if (num_(rows[index][3]) <= 0.001) depletedRows.push(index + 1);
  }
  if (!depletedRows.length) {
    return { status: "SUCCESS", message: "Inventory_Tracker is already clean (0 nil rows)." };
  }
  const metadata = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: "sheets(properties(sheetId,title))",
  });
  const inventorySheet = metadata.data.sheets?.find(
    (sheet) => sheet.properties?.title === "Inventory_Tracker",
  );
  const sheetId = inventorySheet?.properties?.sheetId;
  if (sheetId === undefined || sheetId === null) throw new Error("Inventory_Tracker sheet was not found.");

  const requests: { deleteDimension: { range: { sheetId: number; dimension: "ROWS"; startIndex: number; endIndex: number } } }[] = [];
  let index = depletedRows.length - 1;
  while (index >= 0) {
    const endRow = depletedRows[index];
    let startRow = endRow;
    while (index > 0 && depletedRows[index - 1] === startRow - 1) {
      index -= 1;
      startRow = depletedRows[index];
    }
    requests.push({
      deleteDimension: {
        range: {
          sheetId,
          dimension: "ROWS",
          startIndex: startRow - 1,
          endIndex: endRow,
        },
      },
    });
    index -= 1;
  }
  await sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });
  return {
    status: "SUCCESS",
    message: `Purged ${depletedRows.length} depleted (<=0m) roll row(s) from Inventory_Tracker (formulas preserved).`,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The Finished Goods operation failed.";
}
