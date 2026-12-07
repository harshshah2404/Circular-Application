import "server-only";

import { batchGetRanges_ } from "@/lib/sheets";
import { getGoogleSheetsConnection } from "@/lib/google-sheets";
import { readReferenceMaps_ } from "@/lib/greige-reference";
import { fmtDate_, normalizeColourCode_, num_, round2_, type SheetRow } from "@/lib/helpers";
import {
  buildPuthaStickerObj_,
  buildRollLookupDetail_,
  buildScannerDataFromRows_,
  decodeSmartRollFromRows_,
} from "@/lib/scanner-logic";
import type {
  AllottedActionItem,
  DispatchSlip,
  DispatchSlipLine,
  LookupRollResult,
  LookupRollsBatchResult,
  PartialFulfillmentOrder,
  ProcessAllottedResult,
  ProcessBatchResult,
  RollLookupDetail,
  ScanOrderCutResult,
  ScannerDataResult,
  SmartRoll,
  GenerateDispatchSlipResult,
} from "@/lib/scanner-types";

type ValueUpdate = { range: string; values: unknown[][] };
const RELAY_TIME_ZONE = "Asia/Kolkata";
export type CutLogFallbackMeta = Pick<SmartRoll, "itemCode" | "mill" | "lotNo" | "takaNo" | "colour" | "stock">;
export type TakaCutLogContext = {
  rows: unknown[][];
  updates: Map<string, { range: string; value: unknown }>;
  appendedRows: unknown[][];
};

export function createTakaCutLogContext_(rows: readonly SheetRow[]): TakaCutLogContext {
  return { rows: rows.map((row) => [...row]), updates: new Map(), appendedRows: [] };
}

function columnName(column: number): string {
  let value = column;
  let result = "";
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return result;
}

export function appendTakaCutLog_(
  context: TakaCutLogContext,
  barcode: string,
  logEntry: string,
  fallbackMeta?: CutLogFallbackMeta,
): void {
  const barcodeUpper = barcode.trim().toUpperCase();
  for (let index = context.rows.length - 1; index >= 1; index -= 1) {
    const row = context.rows[index];
    if (String(row[0] ?? "").trim().toUpperCase() !== barcodeUpper) continue;

    const origQty = round2_(num_(row[6]));
    const colHRaw = String(row[7] ?? "").trim();
    let column = 8;
    if (colHRaw !== "" && !(origQty > 0 && !colHRaw.includes("|") && Math.abs(round2_(num_(colHRaw)) - origQty) < 0.01)) {
      while (column <= row.length && String(row[column - 1] ?? "").trim() !== "") column += 1;
    }
    row[column - 1] = logEntry;
    const range = `Taka_Tracker!${columnName(column)}${index + 1}`;
    context.updates.set(range, { range, value: logEntry });
    return;
  }

  if (fallbackMeta) {
    const fallbackRow = [
      barcode,
      fallbackMeta.itemCode,
      fallbackMeta.mill,
      fallbackMeta.lotNo,
      fallbackMeta.takaNo,
      fallbackMeta.colour,
      fallbackMeta.stock,
      logEntry,
    ];
    context.rows.push(fallbackRow);
    context.appendedRows.push(fallbackRow);
  }
}

export function popTakaCutLog_(context: TakaCutLogContext, barcode: string): void {
  if (!barcode) return;
  const barcodeUpper = barcode.trim().toUpperCase();
  for (let index = context.rows.length - 1; index >= 1; index -= 1) {
    const row = context.rows[index];
    if (String(row[0] ?? "").trim().toUpperCase() !== barcodeUpper) continue;

    let lastColumn = row.length;
    while (lastColumn >= 8 && String(row[lastColumn - 1] ?? "").trim() === "") lastColumn -= 1;
    if (lastColumn >= 9) {
      row[lastColumn - 1] = "";
      const range = `Taka_Tracker!${columnName(lastColumn)}${index + 1}`;
      context.updates.set(range, { range, value: "" });
    } else if (lastColumn === 8) {
      const origQty = round2_(num_(row[6]));
      row[7] = origQty > 0 ? origQty : "";
      const range = `Taka_Tracker!H${index + 1}`;
      context.updates.set(range, { range, value: row[7] });
    }
    return;
  }
}

async function writeValues(updates: ValueUpdate[]): Promise<void> {
  if (!updates.length) return;
  const { sheets, spreadsheetId } = getGoogleSheetsConnection();
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: {
      valueInputOption: "USER_ENTERED",
      data: updates,
    },
  });
}

async function appendValues(range: string, rows: unknown[][]): Promise<void> {
  if (!rows.length) return;
  const { sheets, spreadsheetId } = getGoogleSheetsConnection();
  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range,
    valueInputOption: "USER_ENTERED",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: rows },
  });
}

async function getSheetId(title: string): Promise<number> {
  const { sheets, spreadsheetId } = getGoogleSheetsConnection();
  const response = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: "sheets(properties(sheetId,title))",
  });
  const sheet = response.data.sheets?.find((item) => item.properties?.title === title);
  const sheetId = sheet?.properties?.sheetId;
  if (sheetId === undefined || sheetId === null) throw new Error(`The ${title} sheet is unavailable.`);
  return sheetId;
}

async function insertRowAfter(sheetId: number, rowNumber: number): Promise<void> {
  const { sheets, spreadsheetId } = getGoogleSheetsConnection();
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [{
        insertDimension: {
          range: { sheetId, dimension: "ROWS", startIndex: rowNumber, endIndex: rowNumber + 1 },
          inheritFromBefore: true,
        },
      }],
    },
  });
}

async function deleteRows(sheetId: number, rowNumbers: number[]): Promise<void> {
  if (!rowNumbers.length) return;
  const { sheets, spreadsheetId } = getGoogleSheetsConnection();
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [...rowNumbers]
        .sort((first, second) => second - first)
        .map((rowNumber) => ({
          deleteDimension: {
            range: { sheetId, dimension: "ROWS" as const, startIndex: rowNumber - 1, endIndex: rowNumber },
          },
        })),
    },
  });
}

export async function flushTakaCutLog_(context: TakaCutLogContext): Promise<void> {
  const { sheets, spreadsheetId } = getGoogleSheetsConnection();
  if (context.updates.size) {
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: "USER_ENTERED",
        data: [...context.updates.values()].map(({ range, value }) => ({ range, values: [[value]] })),
      },
    });
  }
  await appendValues("Taka_Tracker!A:P", context.appendedRows);
}

export async function decodeSmartRoll_(rawScan: unknown): Promise<SmartRoll | null> {
  const [inventoryRows] = await batchGetRanges_(["Inventory_Tracker!A1:M"]);
  return decodeSmartRollFromRows_(inventoryRows, rawScan);
}

export async function handleLookupRollsBatch_(barcodes: readonly unknown[]): Promise<LookupRollsBatchResult> {
  if (!barcodes.length) return { status: "SUCCESS", results: {} };
  const [inventoryRows] = await batchGetRanges_(["Inventory_Tracker!A1:M"]);
  const results: Extract<LookupRollsBatchResult, { status: "SUCCESS" }>["results"] = {};
  for (const rawBarcode of barcodes) {
    const code = String(rawBarcode ?? "").trim().toUpperCase();
    if (!code || results[code]) continue;
    const roll = decodeSmartRollFromRows_(inventoryRows, code);
    results[code] = roll
      ? { status: "SUCCESS", roll }
      : { status: "ERROR", message: `Roll '${code}' not found in Inventory_Tracker.` };
  }
  return { status: "SUCCESS", results };
}

export async function handleLookupRoll_(barcode: unknown): Promise<LookupRollResult> {
  const [inventoryRows, takaRows, orderRows, allottedRows, shippedRows] = await batchGetRanges_([
    "Inventory_Tracker!A1:M",
    "Taka_Tracker!A1:P",
    "Orders!A1:J",
    "Allotted_Orders!A1:J",
    "Shipped_orders!A1:J",
  ]);
  const roll = decodeSmartRollFromRows_(inventoryRows, barcode);
  if (!roll) return { status: "ERROR", message: `Roll '${String(barcode ?? "")}' not found in Inventory_Tracker.` };
  const detail: RollLookupDetail = buildRollLookupDetail_(roll, takaRows, orderRows, allottedRows, shippedRows);
  return { status: "SUCCESS", roll: detail };
}

function stagedOnRoll(orderRows: readonly SheetRow[], barcodeUpper: string, excludeIndex = -1): number {
  let used = 0;
  for (let index = 1; index < orderRows.length; index += 1) {
    if (index !== excludeIndex && String(orderRows[index][9] ?? "").trim().toUpperCase() === barcodeUpper) {
      used = round2_(used + num_(orderRows[index][7]));
    }
  }
  return used;
}

function matchingOpenRowIndex(
  orderRows: readonly SheetRow[],
  orderId: string,
  roll: SmartRoll,
  pinnedSheetRow: number,
  allowPinned: boolean,
): number {
  if (allowPinned && pinnedSheetRow >= 2 && pinnedSheetRow <= orderRows.length) {
    const candidate = orderRows[pinnedSheetRow - 1];
    if (
      String(candidate[0] ?? "").trim() === orderId
      && !String(candidate[9] ?? "").trim()
      && String(candidate[2] ?? "").trim().toUpperCase() === roll.itemCode.toUpperCase()
      && normalizeColourCode_(candidate[3]) === roll.colour
    ) return pinnedSheetRow - 1;
  }
  for (let index = 1; index < orderRows.length; index += 1) {
    const row = orderRows[index];
    if (
      String(row[0] ?? "").trim() === orderId
      && !String(row[9] ?? "").trim()
      && String(row[2] ?? "").trim().toUpperCase() === roll.itemCode.toUpperCase()
      && normalizeColourCode_(row[3]) === roll.colour
    ) return index;
  }
  return -1;
}

function scannerError(message: string, failedBarcodes?: string[]): ScanOrderCutResult {
  return { status: "ERROR", message, ...(failedBarcodes ? { failedBarcodes } : {}) };
}

export interface ScanOrderCutPayload {
  orderId: string;
  sheetRow?: number;
  barcode: string;
  actualCut?: number | string | null;
  blankCutMode?: "" | "ORDER_QTY" | "ROLL_STOCK";
  varianceResolution?: "" | "SPLIT" | "FORCE_CLOSE";
}

export async function handleScanOrderCut_(payload: ScanOrderCutPayload): Promise<ScanOrderCutResult> {
  if (!payload || typeof payload !== "object") return scannerError("A valid order cut request is required.");
  const orderId = String(payload.orderId ?? "").trim();
  const pinnedSheetRow = Number.parseInt(String(payload.sheetRow ?? ""), 10) || 0;
  const rawBarcode = String(payload.barcode ?? "").trim();
  const rawCut = payload.actualCut === null || payload.actualCut === undefined ? "" : String(payload.actualCut).trim();
  const hasExplicitCut = rawCut !== "" && num_(rawCut) > 0;
  const requestedCut = hasExplicitCut ? round2_(num_(rawCut)) : 0;
  const blankCutMode = payload.blankCutMode ?? "";
  const varianceResolution = payload.varianceResolution ?? "";
  if (!["", "ORDER_QTY", "ROLL_STOCK"].includes(blankCutMode)) {
    return scannerError("Choose either Order Qty or Roll Stock for a blank cut length.");
  }
  if (!["", "SPLIT", "FORCE_CLOSE"].includes(varianceResolution)) {
    return scannerError("Choose either Split or Force Close for the order quantity variance.");
  }
  if (!orderId) return scannerError("Please select or search an Open Sales Order first.");
  if (!rawBarcode) return scannerError("Please scan or enter one or more QR codes.");

  const tokens = rawBarcode.split(/[,;\n]+/).map((token) => token.trim()).filter(Boolean);
  if (!tokens.length) return scannerError("Please scan or enter one or more QR codes.");

  const [orderRowsRead, inventoryRows, takaRows] = await batchGetRanges_([
    "Orders!A1:L",
    "Inventory_Tracker!A1:M",
    "Taka_Tracker!A1:P",
  ]);
  const orderRows: unknown[][] = orderRowsRead.map((row) => [...row]);
  const cutLog = createTakaCutLogContext_(takaRows);
  const varianceRows: unknown[][] = [];

  if (!hasExplicitCut && !blankCutMode) {
    const matches: Array<{
      token: string;
      barcode: string;
      itemCode: string;
      colour: string;
      rollStock: number;
      orderQty: number;
      sheetRow: number;
    }> = [];
    const previewErrors: string[] = [];
    const claimed = new Set<number>();
    for (const token of tokens) {
      const roll = decodeSmartRollFromRows_(inventoryRows, token);
      if (!roll || roll.stock <= 0) {
        previewErrors.push(`${token}: Roll not found or 0m stock`);
        continue;
      }
      const available = round2_(roll.stock - stagedOnRoll(orderRows, roll.barcode.toUpperCase()));
      if (available <= 0) {
        previewErrors.push(`${roll.barcode}: Already fully staged on another order line`);
        continue;
      }
      let foundIndex = -1;
      for (let index = 1; index < orderRows.length; index += 1) {
        const row = orderRows[index];
        if (
          !claimed.has(index)
          && String(row[0] ?? "").trim() === orderId
          && !String(row[9] ?? "").trim()
          && String(row[2] ?? "").trim().toUpperCase() === roll.itemCode.toUpperCase()
          && normalizeColourCode_(row[3]) === roll.colour
        ) {
          foundIndex = index;
          break;
        }
      }
      if (foundIndex < 0) {
        previewErrors.push(`${roll.barcode} (${roll.colour}): No matching open line in Order #${orderId}`);
        continue;
      }
      claimed.add(foundIndex);
      matches.push({
        token,
        barcode: roll.barcode,
        itemCode: roll.itemCode,
        colour: roll.colour,
        rollStock: available,
        orderQty: round2_(num_(orderRows[foundIndex][4])),
        sheetRow: foundIndex + 1,
      });
    }
    if (!matches.length) {
      return {
        status: "ERROR",
        message: `Could not assign QR code(s): ${previewErrors.join(" | ")}`,
        errors: previewErrors,
        failedBarcodes: tokens,
      };
    }
    const message = matches.length === 1
      ? `Actual Cut was left blank for ${matches[0].barcode} (${matches[0].colour} • Available Roll: ${matches[0].rollStock}m • Order Qty: ${matches[0].orderQty}m). Confirm cut length:`
      : `Actual Cut was left blank for ${matches.length} assignable QR code(s)${previewErrors.length ? ` (${previewErrors.length} invalid will be skipped)` : ""}. How should cut lengths be assigned?`;
    return {
      status: "CUT_CONFIRM",
      isMulti: tokens.length > 1,
      matches,
      previewErrors,
      suggestedCut: matches.length === 1 ? Math.min(matches[0].orderQty, matches[0].rollStock) : null,
      orderQty: matches[0].orderQty,
      rollStock: matches[0].rollStock,
      message,
    };
  }

  const orderSheetId = tokens.length > 1 ? await getSheetId("Orders") : undefined;
  const writeOrderLine = async (
    rowIndex: number,
    row: unknown[],
    roll: SmartRoll,
    actualCut: number,
    splitShortage: number,
    normalizedColour: string,
    originalOrderQty: number,
    forceClose: boolean,
  ): Promise<void> => {
    const sheetRow = rowIndex + 1;
    const shouldSplit = splitShortage > 0.5 && !forceClose;
    if (shouldSplit) {
      const splitRow = [
        row[0], row[1], row[2], normalizedColour, splitShortage,
        "", "", "", row[8], "", row[10], row[11] || "",
      ];
      if (orderSheetId === undefined) throw new Error("Could not locate the Orders sheet.");
      await insertRowAfter(orderSheetId, sheetRow);
      await writeValues([
        { range: `Orders!E${sheetRow}:H${sheetRow}`, values: [[actualCut, roll.lotNo, roll.takaNo, actualCut]] },
        { range: `Orders!J${sheetRow}`, values: [[roll.barcode]] },
        { range: `Orders!A${sheetRow + 1}:L${sheetRow + 1}`, values: [splitRow] },
      ]);
      row[4] = actualCut;
      row[5] = roll.lotNo;
      row[6] = roll.takaNo;
      row[7] = actualCut;
      row[9] = roll.barcode;
      orderRows.splice(rowIndex + 1, 0, splitRow);
    } else {
      const ranges: ValueUpdate[] = [
        { range: `Orders!F${sheetRow}:H${sheetRow}`, values: [[roll.lotNo, roll.takaNo, actualCut]] },
        { range: `Orders!J${sheetRow}`, values: [[roll.barcode]] },
      ];
      await writeValues(ranges);
      row[5] = roll.lotNo;
      row[6] = roll.takaNo;
      row[7] = actualCut;
      row[9] = roll.barcode;
      if (splitShortage > 0.5 && forceClose) {
        varianceRows.push([
          fmtDate_(new Date(), "dd-MM-yy HH:mm", RELAY_TIME_ZONE),
          orderId,
          String(row[8] ?? "").trim(),
          String(row[2] ?? "").trim(),
          normalizedColour,
          roll.lotNo,
          roll.takaNo,
          originalOrderQty,
          actualCut,
          splitShortage,
        ]);
      }
    }
  };

  if (tokens.length === 1) {
    const token = tokens[0];
    const roll = decodeSmartRollFromRows_(inventoryRows, token);
    if (!roll || roll.stock <= 0) {
      return scannerError(`Scanned QR '${token}' has 0m available stock or was not found in Inventory_Tracker.`, [token]);
    }
    const targetIndex = matchingOpenRowIndex(orderRows, orderId, roll, pinnedSheetRow, true);
    if (targetIndex < 0) {
      return scannerError(`No open line in Order #${orderId} matches scanned roll ${roll.barcode} (${roll.itemCode} / ${roll.colour}).`, [token]);
    }
    const orderRow = orderRows[targetIndex];
    const orderColour = normalizeColourCode_(orderRow[3]);
    const orderQty = round2_(num_(orderRow[4]));
    const availableStock = round2_(roll.stock - stagedOnRoll(orderRows, roll.barcode.toUpperCase(), targetIndex));
    const actualCut = hasExplicitCut
      ? requestedCut
      : blankCutMode === "ROLL_STOCK"
        ? availableStock
        : availableStock + 1.5 >= orderQty ? orderQty : availableStock;
    if (actualCut <= 0) return scannerError(`Roll ${roll.barcode} has 0m available after existing staged cuts.`, [token]);
    if (round2_(availableStock - actualCut) < -1.5) {
      return scannerError(`Roll Stock Limit Exceeded: ${roll.barcode} has ${availableStock}m available (max allowed cut with 1.5m tolerance is ${round2_(availableStock + 1.5)}m).`, [token]);
    }
    const shortage = round2_(orderQty - actualCut);
    if (shortage > 0.5 && !varianceResolution) {
      return {
        status: "VARIANCE_CONFIRM",
        message: `Cut length (${actualCut}m) is short by ${shortage}m against Order Qty (${orderQty}m). Choose how to handle the balance:`,
        shortage,
        orderQty,
        actualCut,
        orderId,
        sheetRow: targetIndex + 1,
        roll,
      };
    }
    await writeOrderLine(
      targetIndex,
      orderRow,
      roll,
      actualCut,
      shortage,
      orderColour,
      orderQty,
      shortage > 0.5 && varianceResolution === "FORCE_CLOSE",
    );
    if (varianceRows.length) await appendValues("Variance_Log!A:J", varianceRows);
    const remaining = Math.max(0, round2_(availableStock - actualCut));
    appendTakaCutLog_(cutLog, roll.barcode, `${actualCut} | ${remaining}`, {
      itemCode: roll.itemCode,
      mill: roll.mill,
      lotNo: roll.lotNo,
      takaNo: roll.takaNo,
      colour: roll.colour,
      stock: roll.stock,
    });
    await flushTakaCutLog_(cutLog);
    const remnantNote = remaining > 0 && remaining <= 3
      ? ` (Note: Only ${remaining}m remaining on roll — check Fent end-sweep if scrap)`
      : "";
    return {
      status: "SUCCESS",
      assignedCount: 1,
      failedBarcodes: [],
      remnantWarning: remaining > 0 && remaining <= 3,
      remainingOnRoll: remaining,
      message: `Staged ${actualCut}m cut from ${roll.barcode} (${roll.lotNo} / ${roll.takaNo}) for Order #${orderId}.${remnantNote}`,
    };
  }

  const assigned: Array<{
    barcode: string;
    colour: string;
    cutMtrs: number;
    remainingOnRoll: number;
    splitShortage: number;
  }> = [];
  const errors: string[] = [];
  const failedBarcodes: string[] = [];
  let anyRemnantWarning = false;
  for (const token of tokens) {
    const roll = decodeSmartRollFromRows_(inventoryRows, token);
    if (!roll || roll.stock <= 0) {
      errors.push(`${token}: Roll not found or 0m stock`);
      failedBarcodes.push(token);
      continue;
    }
    const index = matchingOpenRowIndex(orderRows, orderId, roll, 0, false);
    if (index < 0) {
      errors.push(`${roll.barcode} (${roll.colour}): No matching open line in Order #${orderId}`);
      failedBarcodes.push(token);
      continue;
    }
    const row = orderRows[index];
    const orderColour = normalizeColourCode_(row[3]);
    const orderQty = round2_(num_(row[4]));
    const available = round2_(roll.stock - stagedOnRoll(orderRows, roll.barcode.toUpperCase(), index));
    if (available <= 0) {
      errors.push(`${roll.barcode}: 0m remaining after already-staged cuts`);
      failedBarcodes.push(token);
      continue;
    }
    const cut = hasExplicitCut
      ? requestedCut
      : blankCutMode === "ROLL_STOCK"
        ? available
        : available + 1.5 >= orderQty ? orderQty : available;
    if (round2_(available - cut) < -1.5) {
      errors.push(`${roll.barcode}: Available ${available}m is less than requested cut ${cut}m`);
      failedBarcodes.push(token);
      continue;
    }
    const shortage = round2_(orderQty - cut);
    await writeOrderLine(
      index,
      row,
      roll,
      cut,
      shortage,
      orderColour,
      orderQty,
      shortage > 0.5 && varianceResolution === "FORCE_CLOSE",
    );
    const remaining = Math.max(0, round2_(available - cut));
    if (remaining > 0 && remaining <= 3) anyRemnantWarning = true;
    appendTakaCutLog_(cutLog, roll.barcode, `${cut} | ${remaining}`, {
      itemCode: roll.itemCode,
      mill: roll.mill,
      lotNo: roll.lotNo,
      takaNo: roll.takaNo,
      colour: roll.colour,
      stock: roll.stock,
    });
    assigned.push({
      barcode: roll.barcode,
      colour: roll.colour,
      cutMtrs: cut,
      remainingOnRoll: remaining,
      splitShortage: shortage > 0.5 && varianceResolution !== "FORCE_CLOSE" ? shortage : 0,
    });
  }
  if (varianceRows.length) await appendValues("Variance_Log!A:J", varianceRows);
  if (assigned.length) await flushTakaCutLog_(cutLog);
  if (!assigned.length) {
    return {
      status: "ERROR",
      message: `No QR codes could be assigned: ${errors.join(" | ")}`,
      errors,
      failedBarcodes,
    };
  }

  const summary = assigned.map((item) =>
    `${item.barcode} (${item.colour}: ${item.cutMtrs}m${item.splitShortage > 0 ? `, split ${item.splitShortage}m open` : ""})`,
  ).join(", ");
  if (errors.length) {
    return {
      status: "PARTIAL_SUCCESS",
      assignedCount: assigned.length,
      assigned,
      errors,
      failedBarcodes,
      remnantWarning: anyRemnantWarning,
      message: `Assigned ${assigned.length} roll(s): ${summary}. Could not assign ${errors.length}: ${errors.join(" | ")}`,
    };
  }
  return {
    status: "SUCCESS",
    assignedCount: assigned.length,
    assigned,
    errors: [],
    failedBarcodes: [],
    remnantWarning: anyRemnantWarning,
    message: `Assigned all ${assigned.length} roll(s) for Order #${orderId}: ${summary}.`,
  };
}

export interface DiscardOrderLinePayload {
  sheetRow: number;
  orderId: string;
  undo?: boolean;
}

export async function handleDiscardOrderLine_(payload: DiscardOrderLinePayload): Promise<{ status: "SUCCESS" | "ERROR"; message: string }> {
  if (!payload || typeof payload !== "object") {
    return { status: "ERROR", message: "A valid Order line selection is required." };
  }
  const [orderRows, takaRows] = await batchGetRanges_(["Orders!A1:L", "Taka_Tracker!A1:P"]);
  const sheetRow = Number.parseInt(String(payload.sheetRow), 10);
  const orderId = String(payload.orderId ?? "").trim();
  if (!sheetRow || sheetRow < 2 || sheetRow > orderRows.length) {
    return { status: "ERROR", message: "Invalid Order row selected." };
  }
  const row = orderRows[sheetRow - 1];
  if (orderId && String(row[0] ?? "").trim() !== orderId) {
    return { status: "ERROR", message: "Order row shifted — please refresh Scanner Dashboard and retry." };
  }
  const barcode = String(row[9] ?? "").trim();
  const undo = payload.undo === true;
  const cutLog = createTakaCutLogContext_(takaRows);
  if (barcode && barcode.toUpperCase() !== "D") popTakaCutLog_(cutLog, barcode);
  await writeValues([
    { range: `Orders!F${sheetRow}:H${sheetRow}`, values: [["", "", ""]] },
    { range: `Orders!J${sheetRow}`, values: [[undo ? "" : "D"]] },
  ]);
  await flushTakaCutLog_(cutLog);
  if (undo) {
    return {
      status: "SUCCESS",
      message: `Cleared staged/discard marker on Order #${orderId}${barcode && barcode.toUpperCase() !== "D" ? " and reverted Taka_Tracker cut log." : "."}`,
    };
  }
  return {
    status: "SUCCESS",
    message: `Marked line on Order #${orderId} as 'D' (Discard on next batch commit).`,
  };
}

export interface ProcessOrderBatchPayload {
  orderId?: string;
  partialPolicy?: "" | "KEEP_OPEN" | "CANCEL_REMAINING";
}

export async function handleProcessOrderBatch_(payload: ProcessOrderBatchPayload): Promise<ProcessBatchResult> {
  if (!payload || typeof payload !== "object") {
    return { status: "ERROR", message: "A valid batch commit request is required." };
  }
  const filterOrderId = String(payload.orderId ?? "").trim();
  const partialPolicy = payload.partialPolicy ?? "";
  if (!["", "KEEP_OPEN", "CANCEL_REMAINING"].includes(partialPolicy)) {
    return { status: "ERROR", message: "Choose Keep Open or Cancel Remaining for partial fulfillment." };
  }
  const [orderRows, inventoryRows] = await batchGetRanges_(["Orders!A1:L", "Inventory_Tracker!A1:M"]);
  const byOrder = new Map<string, PartialFulfillmentOrder>();
  let hasWork = false;
  for (let index = 1; index < orderRows.length; index += 1) {
    const row = orderRows[index];
    const orderId = String(row[0] ?? "").trim();
    if (!orderId || !String(row[2] ?? "").trim() || (filterOrderId && orderId !== filterOrderId)) continue;
    const barcode = String(row[9] ?? "").trim();
    const actual = num_(row[7]);
    const isDiscard = barcode.toUpperCase() === "D";
    const isStaged = !isDiscard && barcode !== "" && actual > 0;
    if (isDiscard || isStaged) hasWork = true;
    let summary = byOrder.get(orderId);
    if (!summary) {
      summary = { orderId, partyName: String(row[8] ?? ""), staged: 0, open: 0, discard: 0 };
      byOrder.set(orderId, summary);
    }
    if (isStaged) summary.staged += 1;
    else if (isDiscard) summary.discard += 1;
    else summary.open += 1;
  }
  if (!hasWork) return { status: "ERROR", message: "No staged cuts or 'D' discards found to commit." };

  const partialOrders = [...byOrder.values()].filter((summary) => summary.staged > 0 && summary.open > 0);
  if (partialOrders.length && !partialPolicy) {
    return {
      status: "PARTIAL_CONFIRM",
      message: `${partialOrders.length} order(s) have unfulfilled open lines alongside staged cuts. Keep remaining lines open or cancel them?`,
      partialOrders,
    };
  }

  const stockByBarcode = new Map<string, number>();
  for (let index = 1; index < inventoryRows.length; index += 1) {
    const barcode = String(inventoryRows[index][0] ?? "").trim().toUpperCase();
    if (barcode && !stockByBarcode.has(barcode)) stockByBarcode.set(barcode, index);
  }
  const nowText = fmtDate_(new Date(), "dd-MMM-yyyy HH:mm", RELAY_TIME_ZONE);
  const allotted: unknown[][] = [];
  const discarded: unknown[][] = [];
  const orderRowsToDelete: number[] = [];
  const inventoryStockUpdates: ValueUpdate[] = [];
  let inventoryDirty = false;
  const inventoryRowsMutable = inventoryRows.map((row) => [...row]);

  for (let index = 1; index < orderRows.length; index += 1) {
    const row = orderRows[index];
    const orderId = String(row[0] ?? "").trim();
    if (!orderId || !String(row[2] ?? "").trim() || (filterOrderId && orderId !== filterOrderId)) continue;
    const barcode = String(row[9] ?? "").trim();
    const actual = round2_(num_(row[7]));
    const isDiscard = barcode.toUpperCase() === "D";
    const isStaged = !isDiscard && barcode !== "" && actual > 0;
    if (isStaged) {
      const inventoryIndex = stockByBarcode.get(barcode.toUpperCase());
      if (inventoryIndex !== undefined) {
        const currentStock = num_(inventoryRowsMutable[inventoryIndex][3]);
        inventoryRowsMutable[inventoryIndex][3] = Math.max(0, round2_(currentStock - actual));
        inventoryDirty = true;
      }
      allotted.push([
        row[0], row[1], row[2], normalizeColourCode_(row[3]), round2_(num_(row[4])),
        row[5], row[6], actual, row[8], barcode, fmtDate_(row[10] || new Date(), "dd-MMM-yyyy", RELAY_TIME_ZONE),
        "", row[11] || "",
      ]);
      orderRowsToDelete.push(index + 1);
    } else if (isDiscard) {
      discarded.push([
        row[0], row[1], row[2], normalizeColourCode_(row[3]), round2_(num_(row[4])),
        row[5], row[6], row[7], row[8], "D", row[10], nowText, "Manual Discard", row[11] || "",
      ]);
      orderRowsToDelete.push(index + 1);
    } else if (
      partialPolicy === "CANCEL_REMAINING"
      && byOrder.get(orderId)?.staged
    ) {
      discarded.push([
        row[0], row[1], row[2], normalizeColourCode_(row[3]), round2_(num_(row[4])),
        "", "", "", row[8], "", row[10], nowText, "Partial Fulfillment Cancel", row[11] || "",
      ]);
      orderRowsToDelete.push(index + 1);
    }
  }

  if (inventoryDirty && inventoryRowsMutable.length > 1) {
    for (let index = 1; index < inventoryRowsMutable.length; index += 1) {
      inventoryStockUpdates.push({ range: `Inventory_Tracker!D${index + 1}`, values: [[inventoryRowsMutable[index][3]]] });
    }
  }
  const { sheets, spreadsheetId } = getGoogleSheetsConnection();
  if (inventoryStockUpdates.length) {
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: { valueInputOption: "USER_ENTERED", data: inventoryStockUpdates },
    });
  }
  await appendValues("Allotted_Orders!A:M", allotted);
  await appendValues("Discarded_Orders!A:N", discarded);
  await deleteRows(await getSheetId("Orders"), orderRowsToDelete);

  return {
    status: "SUCCESS",
    message: `Committed ${allotted.length} cut(s) to Allotted_Orders${discarded.length ? ` and archived ${discarded.length} discarded line(s).` : "."}`,
  };
}

export async function reloadScannerData(role: string): Promise<ScannerDataResult> {
  const reference = await readReferenceMaps_();
  const [orderRows, allottedRows, shippedRows] = await batchGetRanges_([
    "Orders!A1:L",
    "Allotted_Orders!A1:M",
    "Shipped_orders!A1:L",
  ]);
  return buildScannerDataFromRows_(reference, role, orderRows, allottedRows, shippedRows);
}

export interface ProcessAllottedPayload {
  items: AllottedActionItem[];
}

export type ProcessAllottedOutcome = Pick<ProcessAllottedResult, "status" | "message" | "puthaStickers">;

export async function handleProcessAllotted_(payload: ProcessAllottedPayload): Promise<ProcessAllottedOutcome> {
  if (!payload || !Array.isArray(payload.items) || payload.items.length === 0) {
    return {
      status: "ERROR",
      message: "Please choose at least one Allotted row action (S, P, S,P, U, or R-OrderID).",
      puthaStickers: [],
    };
  }

  const [allRows, orderRows, inventoryRows, shippedRows] = await batchGetRanges_([
    "Allotted_Orders!A1:M",
    "Orders!A1:L",
    "Inventory_Tracker!A1:M",
    "Shipped_orders!A1:N",
  ]);
  const actionByRow = new Map<number, string>();
  for (const item of payload.items) {
    const sheetRow = Number(item.sheetRow);
    const action = String(item.action ?? "").trim().toUpperCase();
    if (!Number.isInteger(sheetRow) || sheetRow < 2 || sheetRow > allRows.length) {
      return {
        status: "ERROR",
        message: `Allotted row ${String(item.sheetRow)} is no longer available. Refresh the Scanner Dashboard and retry.`,
        puthaStickers: [],
      };
    }
    const validAction = ["S", "P", "S,P", "P,S", "U"].includes(action) || action.startsWith("R-");
    if (!validAction || (action.startsWith("R-") && !action.slice(2).trim())) {
      return {
        status: "ERROR",
        message: `Choose S, P, S,P, U, or a valid R-<OrderID> action for row ${sheetRow}.`,
        puthaStickers: [],
      };
    }
    actionByRow.set(sheetRow, action);
  }

  const reference = await readReferenceMaps_();
  const orderPartyMap = new Map<string, { partyName: string; clientOrderId: unknown }>();
  for (let index = 1; index < orderRows.length; index += 1) {
    const orderId = String(orderRows[index][0] ?? "").trim();
    if (orderId && !orderPartyMap.has(orderId)) {
      orderPartyMap.set(orderId, {
        partyName: String(orderRows[index][8] ?? "").trim(),
        clientOrderId: orderRows[index][1] ?? "",
      });
    }
  }
  for (let index = 1; index < allRows.length; index += 1) {
    const orderId = String(allRows[index][0] ?? "").trim();
    if (orderId && !orderPartyMap.has(orderId)) {
      orderPartyMap.set(orderId, {
        partyName: String(allRows[index][8] ?? "").trim(),
        clientOrderId: allRows[index][1] ?? "",
      });
    }
  }

  const mutableInventory = inventoryRows.map((row) => [...row]);
  const inventoryIndexByBarcode = new Map<string, number>();
  for (let index = 1; index < mutableInventory.length; index += 1) {
    const barcode = String(mutableInventory[index][0] ?? "").trim().toUpperCase();
    if (barcode && !inventoryIndexByBarcode.has(barcode)) inventoryIndexByBarcode.set(barcode, index);
  }

  const toShip: unknown[][] = [];
  const toRestoreOrders: unknown[][] = [];
  const toAppendInventory: unknown[][] = [];
  const puthaStickers: ProcessAllottedResult["puthaStickers"] = [];
  const rowsToDelete: number[] = [];
  const rowUpdates: ValueUpdate[] = [];
  let inventoryDirty = false;
  let reassignedCount = 0;
  let unallottedCount = 0;
  let takaCutLog: TakaCutLogContext | undefined;
  if ([...actionByRow.values()].some((action) => action === "U")) {
    const [takaRows] = await batchGetRanges_(["Taka_Tracker!A1:P"]);
    takaCutLog = createTakaCutLogContext_(takaRows);
  }

  const dispatchDate = fmtDate_(new Date(), "dd-MMM-yy", RELAY_TIME_ZONE);
  for (const [sheetRow, action] of [...actionByRow.entries()].sort(([first], [second]) => first - second)) {
    const row = allRows[sheetRow - 1];
    const orderId = String(row[0] ?? "").trim();
    const itemCode = String(row[2] ?? "").trim();
    const colour = normalizeColourCode_(row[3]);
    const actualMtrs = round2_(num_(row[7] || row[4]));
    const lotNo = String(row[5] ?? "").trim();
    const takaNo = String(row[6] ?? "").trim();
    const partyName = String(row[8] ?? "").trim();
    const barcode = String(row[9] ?? "").trim();

    if (action.startsWith("R-")) {
      const targetOrderId = action.slice(2).trim();
      const target = orderPartyMap.get(targetOrderId) ?? {
        partyName,
        clientOrderId: row[1] ?? "",
      };
      rowUpdates.push(
        { range: `Allotted_Orders!A${sheetRow}:B${sheetRow}`, values: [[targetOrderId, target.clientOrderId]] },
        { range: `Allotted_Orders!I${sheetRow}`, values: [[target.partyName]] },
        { range: `Allotted_Orders!L${sheetRow}`, values: [[""]] },
      );
      reassignedCount += 1;
      continue;
    }

    if (action === "U") {
      const inventoryIndex = inventoryIndexByBarcode.get(barcode.toUpperCase());
      if (inventoryIndex !== undefined) {
        mutableInventory[inventoryIndex][3] = round2_(num_(mutableInventory[inventoryIndex][3]) + actualMtrs);
        inventoryDirty = true;
      } else if (barcode) {
        toAppendInventory.push([
          barcode,
          itemCode,
          colour,
          actualMtrs,
          lotNo,
          takaNo,
          colour.replace(/^C/i, ""),
          lotNo.replace(/^L/i, ""),
          takaNo.replace(/\D/g, ""),
          "",
          "UNALLOT",
          fmtDate_(new Date(), "dd-MMM-yyyy", RELAY_TIME_ZONE),
          "",
          "",
          "",
          0,
          0,
          0,
        ]);
      }
      if (takaCutLog) appendTakaCutLog_(takaCutLog, barcode, `UNALLOT +${actualMtrs}`);
      toRestoreOrders.push([
        orderId,
        row[1] ?? "",
        itemCode,
        colour,
        round2_(num_(row[4])),
        "",
        "",
        "",
        partyName,
        "",
        row[10] ?? "",
        row[12] || "",
      ]);
      rowsToDelete.push(sheetRow);
      unallottedCount += 1;
      continue;
    }

    const hasPutha = action === "P" || action === "S,P" || action === "P,S";
    const hasShip = action === "S" || action === "S,P" || action === "P,S";
    if (hasPutha) {
      puthaStickers.push(buildPuthaStickerObj_(
        reference,
        orderId,
        itemCode,
        colour,
        actualMtrs,
        lotNo,
        takaNo,
        partyName,
        barcode,
      ));
      if (!hasShip) rowUpdates.push({ range: `Allotted_Orders!L${sheetRow}`, values: [["P-PRINTED"]] });
    }
    if (hasShip) {
      toShip.push([
        orderId,
        row[1] ?? "",
        itemCode,
        colour,
        round2_(num_(row[4])),
        lotNo,
        takaNo,
        actualMtrs,
        partyName,
        barcode,
        dispatchDate,
        "X",
        row[12] || "",
        "-",
      ]);
      rowsToDelete.push(sheetRow);
    }
  }

  const allottedSheetId = rowsToDelete.length ? await getSheetId("Allotted_Orders") : undefined;
  if (takaCutLog) await flushTakaCutLog_(takaCutLog);
  if (inventoryDirty && mutableInventory.length > 1) {
    await writeValues([{
      range: `Inventory_Tracker!D2:D${mutableInventory.length}`,
      values: mutableInventory.slice(1).map((row) => [row[3]]),
    }]);
  }
  await appendValues("Inventory_Tracker!A:R", toAppendInventory);
  if (toShip.length) {
    const firstShipRow = shippedRows.length + 1;
    const lastShipRow = firstShipRow + toShip.length - 1;
    await writeValues([{
      range: `Shipped_orders!A${firstShipRow}:N${lastShipRow}`,
      values: toShip,
    }]);
  }
  await appendValues("Orders!A:L", toRestoreOrders);
  await writeValues(rowUpdates);
  if (allottedSheetId !== undefined) await deleteRows(allottedSheetId, rowsToDelete);

  const summary: string[] = [];
  if (toShip.length) summary.push(`${toShip.length} shipped (queued for Dispatch Slip)`);
  if (puthaStickers.length) summary.push(`${puthaStickers.length} Putha label(s) prepared`);
  if (unallottedCount) summary.push(`${unallottedCount} un-allotted back to stock`);
  if (reassignedCount) summary.push(`${reassignedCount} reassigned`);
  return {
    status: "SUCCESS",
    message: `Processed Allotted Queue: ${summary.join(" | ") || "Done"}.`,
    puthaStickers,
  };
}

export interface GenerateDispatchSlipPayload {
  partyName?: string;
}

export type GenerateDispatchSlipOutcome = Pick<GenerateDispatchSlipResult, "status" | "message" | "slips">;

export async function handleGenerateDispatchSlip_(
  payload: GenerateDispatchSlipPayload,
): Promise<GenerateDispatchSlipOutcome> {
  const filterParty = String(payload?.partyName ?? "").trim().toUpperCase();
  const [shippedRows, logRows] = await batchGetRanges_([
    "Shipped_orders!A1:L",
    "Dispatch_Slip_Log!A1:H",
  ]);
  let maxSlip = 300;
  for (let index = 1; index < logRows.length; index += 1) {
    const match = String(logRows[index][1] ?? "").match(/(\d+)/);
    if (match) maxSlip = Math.max(maxSlip, Number.parseInt(match[1], 10));
  }

  const buckets: Record<string, DispatchSlipLine[]> = Object.create(null) as Record<string, DispatchSlipLine[]>;
  for (let index = 1; index < shippedRows.length; index += 1) {
    const row = shippedRows[index];
    if (String(row[11] ?? "").trim().toUpperCase() !== "X") continue;
    const partyName = String(row[8] || "UNKNOWN PARTY").trim();
    if (filterParty && partyName.toUpperCase() !== filterParty) continue;
    const line: DispatchSlipLine = {
      sheetRow: index + 1,
      orderId: String(row[0] ?? "").trim(),
      clientOrderId: String(row[1] ?? "").trim(),
      partyName,
      itemCode: String(row[2] ?? "").trim(),
      colour: String(row[3] ?? "").trim(),
      lotNo: String(row[5] ?? "").trim(),
      takaNo: String(row[6] ?? "").trim(),
      mtrs: round2_(num_(row[7] || row[4])),
      barcode: String(row[9] ?? "").trim(),
    };
    const partyLines = buckets[partyName] ?? [];
    partyLines.push(line);
    buckets[partyName] = partyLines;
  }
  const parties = Object.keys(buckets);
  if (parties.length === 0) {
    return {
      status: "ERROR",
      message: "No Shipped_orders rows are currently marked 'X' for Dispatch Slip generation.",
      slips: [],
    };
  }

  const now = new Date();
  const nowTimestamp = fmtDate_(now, "dd/MM/yyyy HH:mm:ss", RELAY_TIME_ZONE);
  const printDate = fmtDate_(now, "dd-MMM-yyyy", RELAY_TIME_ZONE);
  const slips: DispatchSlip[] = [];
  const logEntries: unknown[][] = [];
  const clears: ValueUpdate[] = [];

  for (const partyName of parties) {
    const lines = buckets[partyName];
    maxSlip += 1;
    const systemOrderSet: Record<string, true> = Object.create(null) as Record<string, true>;
    const clientOrderSet: Record<string, true> = Object.create(null) as Record<string, true>;
    const qualityGroups = new Map<string, DispatchSlipLine[]>();
    let totalMtrs = 0;
    for (const line of lines) {
      totalMtrs = round2_(totalMtrs + line.mtrs);
      if (line.orderId) systemOrderSet[line.orderId] = true;
      if (line.clientOrderId) clientOrderSet[line.clientOrderId] = true;
      const qualityLines = qualityGroups.get(line.itemCode) ?? [];
      qualityLines.push(line);
      qualityGroups.set(line.itemCode, qualityLines);
      clears.push({ range: `Shipped_orders!L${line.sheetRow}`, values: [[""]] });
    }
    const systemOrders = Object.keys(systemOrderSet).join(", ");
    const clientOrders = Object.keys(clientOrderSet).join(", ");
    const slipNo = `SLIP #${maxSlip}`;
    logEntries.push([
      nowTimestamp,
      slipNo,
      lines.length,
      totalMtrs,
      systemOrders,
      clientOrders,
      partyName,
      "",
    ]);
    slips.push({
      slipNo,
      date: printDate,
      dateUpper: printDate.toUpperCase(),
      partyName,
      systemOrders,
      clientOrders,
      totalTakas: lines.length,
      totalMtrs,
      qualities: Object.fromEntries(qualityGroups),
    });
  }

  await writeValues(clears);
  await appendValues("Dispatch_Slip_Log!A:H", logEntries);
  return {
    status: "SUCCESS",
    message: `Generated ${slips.length} Dispatch Slip(s): ${slips.map((slip) => slip.slipNo).join(", ")}`,
    slips,
  };
}
