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
import {
  appendTakaCutLog_,
  createTakaCutLogContext_,
  flushTakaCutLog_,
} from "@/lib/scanner-operations";
import { decodeSmartRollFromRows_ } from "@/lib/scanner-logic";
import { buildTakaSticker_, getNextTakaSequenceForLot_ } from "@/lib/finished-goods-logic";
import type { SmartRoll } from "@/lib/scanner-types";
import type {
  CustomerReturnPayload,
  FloorExceptionResult,
  ProcessFentPayload,
  SendToRefinishPayload,
} from "@/lib/floor-exceptions-types";

type ValueUpdate = { range: string; values: unknown[][] };

async function updateValues(updates: ValueUpdate[]): Promise<void> {
  if (!updates.length) return;
  const { sheets, spreadsheetId } = getGoogleSheetsConnection();
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: { valueInputOption: "USER_ENTERED", data: updates },
  });
}

async function appendRows(range: string, rows: unknown[][]): Promise<void> {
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

function fentRow(roll: SmartRoll, mtrs: number): unknown[] {
  return [roll.barcode, roll.itemCode, roll.colour, mtrs, roll.lotNo, roll.takaNo, roll.mill, "", "", roll.mill];
}

function error(message: string): FloorExceptionResult {
  return { status: "ERROR", message, stickers: [] };
}

export async function handleProcessFent_(
  payload: ProcessFentPayload,
): Promise<FloorExceptionResult> {
  const barcode = String(payload?.barcode ?? "").trim();
  const mode = payload?.mode;
  const [inventoryRows, takaRows] = await batchGetRanges_([
    "Inventory_Tracker!A1:R",
    "Taka_Tracker!A1:P",
    "Fent!A1:J",
  ]);
  const roll = decodeSmartRollFromRows_(inventoryRows, barcode);
  if (!roll || roll.stock <= 0) {
    return error(`Active roll not found for '${barcode}'.`);
  }

  const log = createTakaCutLogContext_(takaRows);
  if (mode === "FULL") {
    await updateValues([{ range: `Inventory_Tracker!D${roll.sheetRow}`, values: [[0]] }]);
    await appendRows("Fent!A:J", [fentRow(roll, roll.stock)]);
    appendTakaCutLog_(log, roll.barcode, `FENT FULL (${roll.stock}m)`, roll);
    await flushTakaCutLog_(log);
    return {
      status: "SUCCESS",
      message: `Moved full roll ${roll.barcode} (${roll.stock}m) to Fent.`,
      stickers: [],
    };
  }

  if (mode === "END") {
    let fentMtrs = round2_(num_(payload.fentMtrs));
    if (fentMtrs <= 0 || fentMtrs > roll.stock) {
      return error(`End-cut Fent meters must be between 0.1m and ${roll.stock}m.`);
    }

    let remaining = round2_(roll.stock - fentMtrs);
    const autoSwept = remaining > 0 && remaining <= 3;
    if (autoSwept) {
      fentMtrs = roll.stock;
      remaining = 0;
    }
    await updateValues([{ range: `Inventory_Tracker!D${roll.sheetRow}`, values: [[remaining]] }]);
    await appendRows("Fent!A:J", [fentRow(roll, fentMtrs)]);
    appendTakaCutLog_(log, roll.barcode, `FENT ${fentMtrs} | ${remaining}`, roll);
    await flushTakaCutLog_(log);

    const stickers = remaining > 0
      ? [buildTakaSticker_(roll.barcode, roll.itemCode, roll.lotNo, roll.takaNo, roll.colour, remaining, roll.mill, roll.billNo)]
      : [];
    return {
      status: "SUCCESS",
      message: autoSwept
        ? `Logged Fent and auto-swept remaining <=3m balance (${fentMtrs}m total) to Fent.`
        : `Deducted ${round2_(num_(payload.fentMtrs))}m to Fent. Roll ${roll.barcode} remaining stock: ${remaining}m.`,
      stickers,
    };
  }

  if (mode === "MIDDLE") {
    const pieces: number[] = [];
    for (const token of String(payload.goodPieces ?? "").split(",")) {
      const piece = round2_(Number.parseFloat(token.trim()));
      if (Number.isFinite(piece) && piece > 0) pieces.push(piece);
    }
    if (pieces.length < 2) {
      return error("Middle-cut split requires at least 2 good piece lengths separated by commas (e.g. 42.5, 28.0).");
    }
    const sumGood = round2_(pieces.reduce((total, piece) => round2_(total + piece), 0));
    if (sumGood > roll.stock) {
      return error(`Good pieces total (${sumGood}m) exceeds roll stock (${roll.stock}m).`);
    }

    pieces.sort((first, second) => second - first);
    const fentScrap = round2_(roll.stock - sumGood);
    const originalRow = inventoryRows[roll.sheetRow - 1] ?? [];
    const clonedTemplate = Array.from({ length: 18 }, (_, index) => originalRow[index] ?? "");
    await updateValues([{ range: `Inventory_Tracker!D${roll.sheetRow}`, values: [[pieces[0]]] }]);
    appendTakaCutLog_(log, roll.barcode, `MID-SPLIT KEEP ${pieces[0]}m`, roll);

    let nextSequence = getNextTakaSequenceForLot_(inventoryRows, roll.lotNo);
    const inventoryAdds: unknown[][] = [];
    const stickers = [
      buildTakaSticker_(roll.barcode, roll.itemCode, roll.lotNo, roll.takaNo, roll.colour, pieces[0], roll.mill, roll.billNo),
    ];
    for (const piece of pieces.slice(1)) {
      nextSequence += 1;
      const takaNo = normalizeTakaNo_(nextSequence);
      const newBarcode = `${roll.lotNo}${takaNo}${roll.colour}`;
      const cloned = [...clonedTemplate];
      cloned[0] = newBarcode;
      cloned[3] = piece;
      cloned[5] = takaNo;
      cloned[8] = nextSequence;
      cloned[12] = "";
      cloned[13] = "";
      inventoryAdds.push(cloned);
      log.appendedRows.push([
        newBarcode, roll.itemCode, roll.mill, roll.lotNo, takaNo, roll.colour, piece, piece,
      ]);
      stickers.push(buildTakaSticker_(newBarcode, roll.itemCode, roll.lotNo, takaNo, roll.colour, piece, roll.mill, roll.billNo));
    }

    await appendRows("Inventory_Tracker!A:R", inventoryAdds);
    if (fentScrap > 0) await appendRows("Fent!A:J", [fentRow(roll, fentScrap)]);
    await flushTakaCutLog_(log);
    return {
      status: "SUCCESS",
      message: `Middle-cut split complete: longest piece (${pieces[0]}m) kept on ${roll.takaNo}, created ${pieces.length - 1} new Taka(s), and logged ${fentScrap}m to Fent.`,
      stickers,
    };
  }

  return error(`Unsupported Fent mode: ${String(mode)}.`);
}

export async function handleSendToRefinish_(
  payload: SendToRefinishPayload,
): Promise<FloorExceptionResult> {
  const barcode = String(payload?.barcode ?? "").trim();
  const [inventoryRows, takaRows] = await batchGetRanges_([
    "Inventory_Tracker!A1:R",
    "Taka_Tracker!A1:P",
    "RF!A1:P",
  ]);
  const roll = decodeSmartRollFromRows_(inventoryRows, barcode);
  if (!roll || roll.stock <= 0) return error(`Active roll not found for '${barcode}'.`);

  const rfMill = String(payload.rfMill || roll.mill || "CHINCO SILK MILLS").trim();
  const rfMtrs = payload.rfMtrs ? round2_(num_(payload.rfMtrs)) : roll.stock;
  if (rfMtrs <= 0 || rfMtrs > roll.stock) {
    return error(`Re-Finish meters must be between 0.1m and ${roll.stock}m.`);
  }

  const original = inventoryRows[roll.sheetRow - 1] ?? [];
  const remaining = round2_(roll.stock - rfMtrs);
  await updateValues([{ range: `Inventory_Tracker!D${roll.sheetRow}`, values: [[remaining]] }]);
  await appendRows("RF!A:P", [[
    roll.barcode, roll.itemCode, roll.colour, rfMtrs, roll.lotNo, roll.takaNo,
    original[6] ?? "", original[7] ?? "", original[8] ?? "", roll.mill,
    original[10] ?? "", original[11] ?? "", roll.barcode, rfMill,
    fmtDate_(new Date(), "dd-MMM-yyyy"), rfMtrs,
  ]]);
  const log = createTakaCutLogContext_(takaRows);
  appendTakaCutLog_(log, roll.barcode, `RF (${rfMill}) ${rfMtrs} | ${remaining}`, roll);
  await flushTakaCutLog_(log);
  return {
    status: "SUCCESS",
    message: `Transferred ${rfMtrs}m of ${roll.barcode} to Re-Finish (RF) at ${rfMill}. Remaining stock: ${remaining}m.`,
    stickers: [],
  };
}

export function computeCustomerReturnLot_(itemCode: string, colour: string): string {
  const cleanColour = String(colour || "").trim().toUpperCase().replace(/^C/i, "");
  if (!cleanColour || !/^\d+$/.test(cleanColour)) return "L55555";
  if (cleanColour.length === 4) return `L1${cleanColour}`;

  const quality = String(itemCode || "").toUpperCase();
  const paddedColour = (`00${cleanColour}`).slice(-2);
  if (cleanColour.length <= 2) {
    if (/\b25\s*LEA\b/.test(quality)) return `L255${paddedColour}`;
    if (/\b40\s*LEA\b/.test(quality)) return `L405${paddedColour}`;
    if (/\b60\s*LEA\b/.test(quality)) return `L605${paddedColour}`;
    if (/\b80\s*LEA\b/.test(quality)) return `L805${paddedColour}`;
    if (/\b100\s*LEA\b/.test(quality)) return `L105${paddedColour}`;
  }
  return `L60${(`000${cleanColour}`).slice(-3)}`;
}

export async function handleSubmitCustomerReturn_(
  payload: CustomerReturnPayload,
): Promise<FloorExceptionResult> {
  const partyName = String(payload?.partyName ?? "").trim();
  const itemCode = String(payload?.itemCode ?? "").trim();
  const colour = normalizeColourCode_(payload?.colour);
  const mtrs = round2_(num_(payload?.mtrs));
  const reason = String(payload?.reason || "N/A").trim();
  const returnDate = fmtDate_(payload?.date || new Date(), "dd-MMM-yyyy");

  if (!partyName || !itemCode || !colour || mtrs <= 0) {
    return error("Please provide Party Name, Quality, Shade/Colour Code, and Returned Length (>0m).");
  }

  const customLot = String(payload?.lotNo ?? "").trim();
  const returnLot = customLot ? normalizeLotNo_(customLot) : computeCustomerReturnLot_(itemCode, colour);
  const [inventoryRows] = await batchGetRanges_([
    "Inventory_Tracker!A1:R",
    "Taka_Tracker!A1:P",
    "Customer_Returns_Log!A1:I",
  ]);
  const sequence = getNextTakaSequenceForLot_(inventoryRows, returnLot) + 1;
  const takaNo = normalizeTakaNo_(sequence);
  const barcode = `${returnLot}${takaNo}${colour}`;
  const sticker = buildTakaSticker_(barcode, itemCode, returnLot, takaNo, colour, mtrs);

  await appendRows("Customer_Returns_Log!A:I", [[
    returnDate, partyName, itemCode, colour, returnLot, takaNo, mtrs, reason, barcode,
  ]]);
  await appendRows("Inventory_Tracker!A:R", [[
    barcode, itemCode, colour, mtrs, returnLot, takaNo,
    colour.replace(/^C/i, ""), returnLot.replace(/^L/i, ""), sequence,
    "CUSTOMER RETURN", `RET-${partyName.substring(0, 12)}`, returnDate, "", "",
    "RETURN", 0, 0, 0,
  ]]);
  await appendRows("Taka_Tracker!A:P", [[
    barcode, itemCode, `${partyName} (Return)`, returnLot, takaNo, colour, mtrs, mtrs,
  ]]);

  return {
    status: "SUCCESS",
    message: `Logged Customer Return ${barcode} (${mtrs}m from ${partyName}) into Inventory_Tracker & Customer_Returns_Log.`,
    stickers: [sticker],
  };
}

