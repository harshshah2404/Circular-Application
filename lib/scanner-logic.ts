import "server-only";

import type { ReferenceMaps } from "@/lib/greige-types";
import { fmtDate_, normalizeColourCode_, num_, round2_, type SheetRow } from "@/lib/helpers";
import type {
  AllottedLineItem,
  OpenOrderSummary,
  OrderLineItem,
  PendingDispatchRow,
  PuthaSticker,
  RollLookupDetail,
  RollOrderReference,
  ScannerData,
  SmartRoll,
} from "@/lib/scanner-types";

export const SHADE_BASED_QUALITIES: readonly string[] = Object.freeze([
  'PURE LINEN 25 LEA "58"',
  'PURE LINEN 40 LEA "58"',
  'PURE LINEN 60 LEA "58"',
  "TENCEL LINEN",
  'SATIN LINEN "58"',
  "DOUBLE GEORGETTE",
  'VERVE LINEN "58"',
  'COTTON LINEN "58"',
  "ARMANIA",
  "EXCEL X EXCEL LINEN",
  "RAW SILK",
  "GAUZE LINEN",
  "SILKY SUITING",
  "POLY SATIN",
  'VENICE "58"',
  "40 LEA EXCEL X EXCEL",
]);

export function parseItemAndWidth_(itemCode: string): { itemDisplay: string; width: string } {
  const raw = String(itemCode || "").trim();
  let width = '58"';
  const match = raw.match(/["'](\d{2})["']|\b(\d{2})\s*(?:"|''|inch(?:es)?|in\b)/i);
  if (match) width = `${match[1] || match[2]}"`;
  const itemDisplay = raw
    .replace(/\s*["']\d{2}["']\s*/g, " ")
    .replace(/\s*\b\d{2}\s*(?:"|''|inch(?:es)?|in\b)\s*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return { itemDisplay: itemDisplay || raw, width };
}

export function buildPuthaStickerObj_(
  reference: ReferenceMaps,
  orderId: string,
  itemCode: string,
  colour: string,
  mtrs: number,
  lotNo: string,
  takaNo: string,
  partyName: string,
  barcode: string,
): PuthaSticker {
  const itemUpper = String(itemCode || "").trim().toUpperCase();
  const parsed = parseItemAndWidth_(itemCode);
  const merchant = reference.merchantMap?.[itemUpper]?.merchant;
  const cleanShade = String(colour || "").trim().replace(/^C/i, "");
  return {
    orderId,
    merchantName: (merchant ? String(merchant).trim() : parsed.itemDisplay).toUpperCase(),
    itemCode,
    itemDisplay: parsed.itemDisplay,
    width: parsed.width,
    labelType: SHADE_BASED_QUALITIES.includes(itemUpper) ? "SHADE NO" : "DESIGN NO",
    colour,
    shadeDisplay: cleanShade || String(colour || "").trim(),
    mtrs: round2_(mtrs),
    lotNo,
    takaNo,
    partyName,
    barcode: barcode || `${lotNo}${takaNo}${colour}`,
  };
}

export function rowToRoll_(row: SheetRow, sheetRow: number): SmartRoll {
  return {
    sheetRow,
    barcode: String(row[0] ?? "").trim(),
    itemCode: String(row[1] ?? "").trim(),
    colour: normalizeColourCode_(row[2]),
    stock: round2_(num_(row[3])),
    lotNo: String(row[4] ?? "").trim(),
    takaNo: String(row[5] ?? "").trim(),
    mill: String(row[9] || row[6] || "").trim(),
    billNo: String(row[10] ?? "").trim(),
    billDate: fmtDate_(row[11], "dd-MMM-yyyy"),
  };
}

export function decodeSmartRollFromRows_(rows: readonly SheetRow[], rawScan: unknown): SmartRoll | null {
  const code = String(rawScan ?? "").trim().toUpperCase();
  if (!code || !rows.length) return null;

  let zeroFallback: SmartRoll | null = null;
  for (let index = 1; index < rows.length; index += 1) {
    const barcode = String(rows[index][0] ?? "").trim().toUpperCase();
    const qrCode = String(rows[index][12] ?? "").trim().toUpperCase();
    if (barcode === code || qrCode === code) {
      const roll = rowToRoll_(rows[index], index + 1);
      if (roll.stock > 0) return roll;
      if (!zeroFallback) zeroFallback = roll;
    }
  }

  const structured = code.match(/^L0*(\w+?)T0*(\d+)C(.+)$/i);
  if (structured) {
    const targetLot = structured[1].replace(/^0+/, "");
    const targetTaka = Number.parseInt(structured[2], 10);
    const targetColour = `C${structured[3].replace(/^C/i, "")}`;
    for (let index = 1; index < rows.length; index += 1) {
      const row = rows[index];
      const lot = String(row[4] ?? "").toUpperCase().replace(/^L0*/, "");
      const taka = Number.parseInt(String(row[5] ?? "").replace(/\D/g, ""), 10);
      const colour = normalizeColourCode_(row[2]);
      if (lot === targetLot && taka === targetTaka && colour === targetColour && num_(row[3]) > 0) {
        return rowToRoll_(row, index + 1);
      }
    }
  }

  if (code.length === 13 && code[0] !== "L") {
    const lot = code.slice(0, 5).replace(/^0+/, "");
    const taka = Number.parseInt(code.slice(5, 7), 10);
    const rawColour = code.slice(7).replace(/^0+/, "");
    const colour = normalizeColourCode_(rawColour || "0");
    for (let index = 1; index < rows.length; index += 1) {
      const row = rows[index];
      const rowLot = String(row[4] ?? "").toUpperCase().replace(/^L0*/, "");
      const rowTaka = Number.parseInt(String(row[5] ?? "").replace(/\D/g, ""), 10);
      if (rowLot === lot && rowTaka === taka && normalizeColourCode_(row[2]) === colour && num_(row[3]) > 0) {
        return rowToRoll_(row, index + 1);
      }
    }
  }

  return zeroFallback;
}

export function buildScannerDataFromRows_(
  reference: ReferenceMaps,
  role: string,
  orderRows: readonly SheetRow[],
  allottedRows: readonly SheetRow[],
  shippedRows: readonly SheetRow[],
): ScannerData {
  const isFloor = role === "Floor";
  const orderMap = new Map<string, OpenOrderSummary>();
  const orderLines: OrderLineItem[] = [];
  let stagedCount = 0;
  let discardCount = 0;

  for (let index = 1; index < orderRows.length; index += 1) {
    const row = orderRows[index];
    const orderId = String(row[0] ?? "").trim();
    const itemCode = String(row[2] ?? "").trim();
    if (!orderId || !itemCode) continue;

    const barcode = String(row[9] ?? "").trim();
    const actualMtrs = num_(row[7]);
    const isDiscard = barcode.toUpperCase() === "D";
    const isStaged = !isDiscard && barcode !== "" && actualMtrs > 0;
    if (isStaged) stagedCount += 1;
    if (isDiscard) discardCount += 1;
    const partyName = String(row[8] ?? "").trim();
    const packType = reference.partyPackMap[partyName.toUpperCase()] || "Lump";
    const line: OrderLineItem = {
      sheetRow: index + 1,
      orderId,
      clientOrderId: String(row[1] ?? "").trim(),
      itemCode,
      colour: normalizeColourCode_(row[3]),
      qty: round2_(num_(row[4])),
      lotNo: String(row[5] ?? "").trim(),
      takaNo: String(row[6] ?? "").trim(),
      actualMtrs: round2_(actualMtrs),
      partyName,
      packType,
      barcode,
      date: fmtDate_(row[10], "dd-MMM-yyyy"),
      price: isFloor ? null : round2_(num_(row[11])),
      state: isDiscard ? "DISCARD" : isStaged ? "STAGED" : "OPEN",
    };
    orderLines.push(line);

    let order = orderMap.get(orderId);
    if (!order) {
      order = {
        orderId,
        partyName,
        packType,
        clientOrderId: line.clientOrderId,
        date: line.date,
        openLines: 0,
        stagedLines: 0,
        totalQty: 0,
      };
      orderMap.set(orderId, order);
    }
    if (line.state === "OPEN") order.openLines += 1;
    if (line.state === "STAGED") order.stagedLines += 1;
    order.totalQty = round2_(order.totalQty + line.qty);
  }

  const openOrders = [...orderMap.values()].sort(
    (first, second) => (Number.parseInt(second.orderId, 10) || 0) - (Number.parseInt(first.orderId, 10) || 0),
  );
  const allottedLines: AllottedLineItem[] = [];
  for (let index = 1; index < allottedRows.length; index += 1) {
    const row = allottedRows[index];
    const orderId = String(row[0] ?? "").trim();
    if (!orderId) continue;
    const partyName = String(row[8] ?? "").trim();
    allottedLines.push({
      sheetRow: index + 1,
      orderId,
      clientOrderId: String(row[1] ?? "").trim(),
      itemCode: String(row[2] ?? "").trim(),
      colour: normalizeColourCode_(row[3]),
      qty: round2_(num_(row[4])),
      lotNo: String(row[5] ?? "").trim(),
      takaNo: String(row[6] ?? "").trim(),
      actualMtrs: round2_(num_(row[7] || row[4])),
      partyName,
      packType: reference.partyPackMap[partyName.toUpperCase()] || "Lump",
      barcode: String(row[9] ?? "").trim(),
      date: fmtDate_(row[10], "dd-MMM-yyyy"),
      action: String(row[11] ?? "").trim(),
      price: isFloor ? null : round2_(num_(row[12])),
    });
  }

  const pendingDispatchPreview: PendingDispatchRow[] = [];
  for (let index = shippedRows.length - 1; index >= 1; index -= 1) {
    const row = shippedRows[index];
    if (String(row[11] ?? "").trim().toUpperCase() !== "X") continue;
    pendingDispatchPreview.push({
      sheetRow: index + 1,
      orderId: String(row[0] ?? "").trim(),
      itemCode: String(row[2] ?? "").trim(),
      colour: String(row[3] ?? "").trim(),
      actualMtrs: round2_(num_(row[7] || row[4])),
      lotNo: String(row[5] ?? "").trim(),
      takaNo: String(row[6] ?? "").trim(),
      partyName: String(row[8] ?? "").trim(),
      barcode: String(row[9] ?? "").trim(),
      date: fmtDate_(row[10], "dd-MMM-yyyy"),
    });
  }

  return {
    status: "SUCCESS",
    openOrders,
    orderLines,
    stagedCount,
    discardCount,
    allottedLines,
    pendingDispatchCount: pendingDispatchPreview.length,
    pendingDispatchPreview: pendingDispatchPreview.slice(0, 50),
  };
}

export function buildRollLookupDetail_(
  roll: SmartRoll,
  takaRows: readonly SheetRow[],
  orderRows: readonly SheetRow[],
  allottedRows: readonly SheetRow[],
  shippedRows: readonly SheetRow[],
): RollLookupDetail {
  let origQty = roll.stock;
  const cuts: string[] = [];
  for (let index = takaRows.length - 1; index >= 1; index -= 1) {
    const row = takaRows[index];
    if (String(row[0] ?? "").trim().toUpperCase() !== roll.barcode.toUpperCase()) continue;
    origQty = round2_(num_(row[6])) || roll.stock;
    for (let column = 7; column < row.length; column += 1) {
      const value = String(row[column] ?? "").trim();
      if (!value) continue;
      if (column === 7 && !value.includes("|") && Math.abs(round2_(num_(value)) - origQty) < 0.01) continue;
      cuts.push(value);
    }
    break;
  }

  const orderRefs: RollOrderReference[] = [];
  const ledgers: ReadonlyArray<{ rows: readonly SheetRow[]; stage: RollOrderReference["stage"] }> = [
    { rows: orderRows, stage: "Staged" },
    { rows: allottedRows, stage: "Allotted" },
    { rows: shippedRows, stage: "Shipped" },
  ];
  for (const ledger of ledgers) {
    for (let index = ledger.rows.length - 1; index >= 1; index -= 1) {
      const row = ledger.rows[index];
      if (String(row[9] ?? "").trim().toUpperCase() !== roll.barcode.toUpperCase()) continue;
      orderRefs.push({
        stage: ledger.stage,
        orderId: String(row[0] ?? "").trim(),
        partyName: String(row[8] ?? "").trim(),
        mtrs: round2_(num_(row[7] || row[4])),
      });
      if (orderRefs.length >= 8) break;
    }
    if (orderRefs.length >= 8) break;
  }

  return { ...roll, origQty, cuts, orderRefs };
}
