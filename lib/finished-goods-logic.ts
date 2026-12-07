import "server-only";
import { normalizeColourCode_, normalizeLotNo_, num_, round2_ } from "@/lib/helpers";
import type {
  FinishedGoodsReference,
  PuthaSticker,
  TakaSplit,
  TakaSticker,
} from "@/lib/finished-goods-types";
import type { SheetRow } from "@/lib/helpers";

export const SHADE_BASED_QUALITIES = [
  'PURE LINEN 25 LEA "58"', 'PURE LINEN 40 LEA "58"', 'PURE LINEN 60 LEA "58"',
  "TENCEL LINEN", 'SATIN LINEN "58"', "DOUBLE GEORGETTE", 'VERVE LINEN "58"',
  'COTTON LINEN "58"', "ARMANIA", "EXCEL X EXCEL LINEN", "RAW SILK",
  "GAUZE LINEN", "SILKY SUITING", "POLY SATIN", 'VENICE "58"', "40 LEA EXCEL X EXCEL",
] as const;

export interface PendingMillJob {
  rowIndex: number;
  row: SheetRow;
  rmLotId: string;
}

export interface MillJobReceiptCalculation {
  maxAllowedShrinkageMtrs: number;
  remainingAfter: number;
  closesJob: boolean;
  cumulativeReceived: number;
  shrinkagePct: number;
  effectiveRmCost: number;
  landedCost: number;
}

export function calculateMillJobReceipt_({
  originalGreigeMtrs,
  pendingBefore,
  totalFgMtrs,
  rmRate,
  dyeingRate,
}: {
  originalGreigeMtrs: number;
  pendingBefore: number;
  totalFgMtrs: number;
  rmRate: number;
  dyeingRate: number;
}): MillJobReceiptCalculation {
  const maxAllowedShrinkageMtrs = round2_(originalGreigeMtrs * 0.03);
  const remainingAfter = round2_(pendingBefore - totalFgMtrs);
  const closesJob = remainingAfter <= maxAllowedShrinkageMtrs + 0.001;
  const cumulativeReceived = closesJob
    ? Math.max(totalFgMtrs, round2_(originalGreigeMtrs - Math.max(0, remainingAfter)))
    : totalFgMtrs;
  const shrinkagePct = closesJob && originalGreigeMtrs > 0
    ? round2_(((originalGreigeMtrs - cumulativeReceived) / originalGreigeMtrs) * 100)
    : round2_(originalGreigeMtrs > 0
      ? ((pendingBefore - totalFgMtrs) / originalGreigeMtrs) * 100
      : 0);
  const effectiveRmCost = closesJob && cumulativeReceived > 0
    ? round2_((originalGreigeMtrs * rmRate) / cumulativeReceived)
    : rmRate;
  return {
    maxAllowedShrinkageMtrs,
    remainingAfter,
    closesJob,
    cumulativeReceived,
    shrinkagePct,
    effectiveRmCost,
    landedCost: round2_(effectiveRmCost + dyeingRate),
  };
}

export function parseColourTakaSplits_(splitsText: string): TakaSplit[] {
  const raw = String(splitsText ?? "").trim();
  if (!raw) {
    throw new Error("Please enter colour & taka meter splits (e.g. C115: 78.55, 80.03 | C116: 60, 55.5).");
  }
  const parsed: TakaSplit[] = [];
  for (const blockValue of raw.split("|")) {
    const block = blockValue.trim();
    if (!block) continue;
    const colonIndex = block.indexOf(":");
    if (colonIndex === -1) {
      throw new Error(`Invalid split block '${block}'. Expected format 'C115: 78.55, 80.03'.`);
    }
    const colour = normalizeColourCode_(block.slice(0, colonIndex));
    if (!colour) throw new Error(`Missing shade/colour code in '${block}'.`);
    for (const tokenValue of block.slice(colonIndex + 1).split(",")) {
      const token = tokenValue.trim();
      if (!token) continue;
      const mtrs = round2_(Number.parseFloat(token));
      if (!Number.isFinite(mtrs) || mtrs < 1 || mtrs > 250) {
        throw new Error(`Invalid taka length '${token}' for ${colour}. Each roll must be between 1m and 250m.`);
      }
      parsed.push({ colour, mtrs });
    }
  }
  if (!parsed.length) throw new Error("No valid taka roll lengths found in splits input.");
  return parsed;
}

export function parseDirectLengths_(lengthsText: string, colour: string, rowNumber: number): TakaSplit[] {
  const tokens = String(lengthsText ?? "").split(/[\s,;]+/).filter(Boolean);
  const splits: TakaSplit[] = [];
  for (const token of tokens) {
    const mtrs = round2_(num_(token));
    if (mtrs < 1 || mtrs > 250) {
      throw new Error(`Row ${rowNumber}: Invalid taka length '${token}' for ${colour}. Each roll must be between 1m and 250m.`);
    }
    splits.push({ colour, mtrs });
  }
  if (!splits.length) throw new Error(`Row ${rowNumber}: No valid numeric lengths found.`);
  return splits;
}

export function getNextTakaSequenceForLot_(inventoryRows: readonly SheetRow[], lotNo: string): number {
  let maxTaka = 0;
  for (let index = 1; index < inventoryRows.length; index += 1) {
    const row = inventoryRows[index];
    if (String(row[4] ?? "").trim().toUpperCase() !== lotNo.toUpperCase()) continue;
    const digits = String(row[5] ?? "").replace(/\D/g, "");
    if (digits) maxTaka = Math.max(maxTaka, Number.parseInt(digits, 10));
  }
  return maxTaka;
}

export function findPendingMillJob_(
  jobRows: readonly SheetRow[],
  rmLotId: string,
  rawLotNo: string,
): PendingMillJob | null {
  const normalizedRequestLot = rawLotNo ? normalizeLotNo_(rawLotNo) : "";
  const rawUpper = String(rawLotNo ?? "").trim().toUpperCase();
  const rmUpper = String(rmLotId ?? "").trim().toUpperCase();
  for (let index = 1; index < jobRows.length; index += 1) {
    const row = jobRows[index];
    if (String(row[7] ?? "").trim().toLowerCase() !== "pending") continue;
    const rowRmLotId = String(row[2] ?? "").trim();
    const rowFgLot = String(row[6] ?? "").trim();
    const normalizedFgLot = rowFgLot ? normalizeLotNo_(rowFgLot) : "";
    if (
      (rmUpper && rowRmLotId.toUpperCase() === rmUpper)
      || (normalizedRequestLot && normalizedFgLot === normalizedRequestLot)
      || (rawUpper && rowRmLotId.toUpperCase() === rawUpper)
    ) {
      return { rowIndex: index + 1, row, rmLotId: rowRmLotId };
    }
  }
  return null;
}

export function buildTakaSticker_(
  barcode: string,
  itemCode: string,
  lotNo: string,
  takaNo: string,
  colour: string,
  mtrs: number,
  mill?: string,
  billNo?: string,
): TakaSticker {
  return { barcode, itemCode, lotNo, takaNo, colour, mtrs, mill, billNo };
}

export function parseItemAndWidth_(itemCode: string): { itemDisplay: string; width: string } {
  const raw = String(itemCode ?? "").trim();
  const match = raw.match(/["'](\d{2})["']|\b(\d{2})\s*(?:"|''|inch(?:es)?|in\b)/i);
  const width = match ? `${match[1] || match[2]}"` : '58"';
  const itemDisplay = raw
    .replace(/\s*["']\d{2}["']\s*/g, " ")
    .replace(/\s*\b\d{2}\s*(?:"|''|inch(?:es)?|in\b)\s*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return { itemDisplay: itemDisplay || raw, width };
}

export function buildPuthaStickerObj_(
  reference: FinishedGoodsReference,
  orderId: string,
  itemCode: string,
  colour: string,
  mtrs: number,
  lotNo: string,
  takaNo: string,
  partyName: string,
  barcode: string,
): PuthaSticker {
  const itemUpper = itemCode.trim().toUpperCase();
  const parsed = parseItemAndWidth_(itemCode);
  const mappedMerchant = reference.merchantMap[itemUpper]?.merchant;
  const merchantName = mappedMerchant?.trim().toUpperCase() || parsed.itemDisplay.toUpperCase();
  const cleanShade = colour.trim().replace(/^C/i, "");
  return {
    orderId,
    merchantName,
    itemCode,
    itemDisplay: parsed.itemDisplay,
    width: parsed.width,
    labelType: SHADE_BASED_QUALITIES.some((quality) => quality === itemUpper)
      ? "SHADE NO"
      : "DESIGN NO",
    colour,
    shadeDisplay: cleanShade || colour.trim(),
    mtrs: round2_(mtrs),
    lotNo,
    takaNo,
    partyName,
    barcode: barcode || `${lotNo}${takaNo}${colour}`,
  };
}

export function totalSplitMeters(splits: readonly TakaSplit[]): number {
  return splits.reduce((total, split) => round2_(total + split.mtrs), 0);
}

export function makeDirectInventoryRow(
  barcode: string,
  itemCode: string,
  split: TakaSplit,
  lotNo: string,
  takaNo: string,
  sequence: number,
  mill: string,
  billNo: string,
  billDate: string,
  purchaseRate: number,
): unknown[] {
  return [
    barcode, itemCode, split.colour, split.mtrs, lotNo, takaNo,
    split.colour.replace(/^C/i, ""), lotNo.replace(/^L/i, ""), sequence,
    mill, billNo, billDate, "", "", "DIRECT", purchaseRate, 0, purchaseRate,
  ];
}
