import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getCurrentAccessContext } from "@/lib/access-control";
import { FINISHED_GOODS_CACHE_TAG } from "@/lib/finished-goods-cache";
import { batchGetRanges_ } from "@/lib/sheets";
import { fmtDate_, normalizeLotNo_, num_, round2_ } from "@/lib/helpers";
import { readReferenceMaps_, resolveFinishedQuality_ } from "@/lib/greige-reference";
import type {
  FinishedGoodsBootstrap,
  OpenMillJob,
  PuthaSticker,
  RecentLotSummary,
  SearchStickersPayload,
  StickerSearchResponse,
  TakaSticker,
} from "@/lib/finished-goods-types";
import { buildPuthaStickerObj_ } from "@/lib/finished-goods-logic";

async function getCachedFinishedGoodsBootstrap(
  email: string,
  role: FinishedGoodsBootstrap["role"],
  maskRates: boolean,
): Promise<FinishedGoodsBootstrap> {
  "use cache";
  cacheLife("minutes");
  cacheTag(FINISHED_GOODS_CACHE_TAG);
  if (role === "Unauthorized") {
    return {
      status: "ERROR",
      message: "Access Denied: user is not listed in Access_Control.",
      email,
      role,
      openMillJobs: [],
      recentLots: [],
      mills: [],
      qualities: [],
    };
  }

  const [reference, [rmRows, jobRows, inventoryRows]] = await Promise.all([
    readReferenceMaps_(),
    batchGetRanges_([
      "RM_Tracker!A1:I",
      "Job_Work_Ledger!A1:H",
      "Inventory_Tracker!A1:K",
    ]),
  ]);
  const rmRates = new Map<string, number>();
  for (let index = 1; index < rmRows.length; index += 1) {
    const rmLotId = String(rmRows[index][1] ?? "").trim();
    if (rmLotId) rmRates.set(rmLotId, num_(rmRows[index][5]));
  }

  const mills = new Set<string>(["Chinco Silk Mills"]);
  const openMillJobs: OpenMillJob[] = [];
  for (let index = 1; index < jobRows.length; index += 1) {
    const row = jobRows[index];
    const mill = String(row[1] ?? "").trim();
    const rmLotId = String(row[2] ?? "").trim();
    if (mill) mills.add(mill);
    if (!rmLotId || String(row[7] ?? "").trim().toLowerCase() !== "pending") continue;
    openMillJobs.push({
      issueDate: fmtDate_(row[0], "dd-MMM-yyyy"),
      mill,
      rmLotId,
      greigeMtrs: round2_(num_(row[3])),
      fgQuality: referenceQuality(reference, row[4]),
      dyeingRate: maskRates ? 0 : round2_(num_(row[5])),
      rmRate: maskRates ? 0 : round2_(rmRates.get(rmLotId) ?? 0),
      fgLotNo: String(row[6] ?? "").trim(),
    });
  }

  const recentLots: RecentLotSummary[] = [];
  const lotMap = new Map<string, RecentLotSummary>();
  const qualities = new Set(reference.qualities);
  for (let index = inventoryRows.length - 1; index >= 1; index -= 1) {
    const row = inventoryRows[index];
    const lotNo = String(row[4] ?? "").trim();
    const itemCode = String(row[1] ?? "").trim();
    const mill = String(row[9] || row[6] || "").trim();
    const stock = num_(row[3]);
    const billNo = String(row[10] ?? "").trim();
    if (itemCode && !/\bgreige\b/i.test(itemCode)) qualities.add(itemCode);
    if (mill && !/^\d+$/.test(mill) && !mill.startsWith("C")) mills.add(mill);
    if (!lotNo || stock <= 0) continue;

    let lot = lotMap.get(lotNo);
    if (!lot) {
      if (recentLots.length >= 45) continue;
      lot = { lotNo, itemCode, mill, billNo, takaCount: 0, totalMtrs: 0 };
      lotMap.set(lotNo, lot);
      recentLots.push(lot);
    }
    lot.takaCount += 1;
    lot.totalMtrs = round2_(lot.totalMtrs + stock);
  }
  return {
    status: "SUCCESS",
    email,
    role,
    openMillJobs,
    recentLots,
    mills: [...mills].sort(),
    qualities: [...qualities].sort(),
  };
}

function referenceQuality(
  reference: Awaited<ReturnType<typeof readReferenceMaps_>>,
  raw: unknown,
): string {
  return resolveFinishedQuality_(reference, raw);
}

export async function loadFinishedGoodsBootstrap(): Promise<FinishedGoodsBootstrap> {
  const context = await getCurrentAccessContext();
  try {
    return await getCachedFinishedGoodsBootstrap(context.email, context.role, context.shouldMaskRates);
  } catch (error) {
    console.error("Could not load Finished Goods data from Google Sheets.", error);
    return {
      status: "ERROR",
      message: "Finished Goods data could not be loaded. Confirm the Sheets connection and required inventory ledgers are available.",
      email: context.email,
      role: context.role,
      openMillJobs: [],
      recentLots: [],
      mills: [],
      qualities: [],
    };
  }
}

export async function searchStickerData(
  payload: SearchStickersPayload,
): Promise<StickerSearchResponse> {
  const query = String(payload.query ?? "").trim();
  const mode = payload.mode;
  if (!query) {
    return { status: "ERROR", message: "Please enter a Lot No, Mill Bill No, Order ID, or Barcode to search." };
  }
  if (mode === "PUTHA") {
    const reference = await readReferenceMaps_();
    const [allottedRows, shippedRows] = await batchGetRanges_([
      "Allotted_Orders!A1:J",
      "Shipped_orders!A1:J",
    ]);
    const puthaStickers: PuthaSticker[] = [];
    const queryUpper = query.toUpperCase();
    for (const rows of [allottedRows, shippedRows]) {
      for (let index = rows.length - 1; index >= 1; index -= 1) {
        const row = rows[index];
        const orderId = String(row[0] ?? "").trim();
        const partyName = String(row[8] ?? "").trim();
        const barcode = String(row[9] ?? "").trim();
        if (
          orderId.toUpperCase() !== queryUpper
          && !partyName.toUpperCase().includes(queryUpper)
          && barcode.toUpperCase() !== queryUpper
        ) continue;
        puthaStickers.push(buildPuthaStickerObj_(
          reference,
          orderId,
          String(row[2] ?? ""),
          String(row[3] ?? ""),
          num_(row[7] || row[4]),
          String(row[5] ?? ""),
          String(row[6] ?? ""),
          partyName,
          barcode,
        ));
        if (puthaStickers.length >= 100) break;
      }
      if (puthaStickers.length >= 100) break;
    }
    return puthaStickers.length
      ? {
          status: "SUCCESS",
          mode: "PUTHA",
          message: `Found ${puthaStickers.length} Putha packing label(s) matching '${query}'.`,
          puthaStickers,
        }
      : { status: "ERROR", message: `No Allotted or Shipped rolls found matching '${query}' for Putha labels.` };
  }
  if (mode !== "TAKA") {
    return { status: "ERROR", message: "Choose either TAKA or PUTHA sticker search." };
  }

  const [inventoryRows] = await batchGetRanges_(["Inventory_Tracker!A1:K"]);
  const queryUpper = query.toUpperCase();
  const normalizedLot = normalizeLotNo_(queryUpper);
  const stickers: TakaSticker[] = [];
  for (let index = 1; index < inventoryRows.length; index += 1) {
    const row = inventoryRows[index];
    const stock = num_(row[3]);
    if (stock <= 0 && !payload.includeZero) continue;
    const barcode = String(row[0] ?? "").trim();
    const itemCode = String(row[1] ?? "").trim();
    const colour = String(row[2] ?? "").trim();
    const lotNo = String(row[4] ?? "").trim();
    const takaNo = String(row[5] ?? "").trim();
    const billNo = String(row[10] ?? "").trim();
    const strippedLot = lotNo.replace(/^L0*/i, "");
    const strippedQuery = queryUpper.replace(/^L0*/i, "");
    const matched = lotNo.toUpperCase() === queryUpper
      || lotNo.toUpperCase() === normalizedLot
      || strippedLot === strippedQuery
      || (Boolean(billNo) && billNo.toUpperCase() === queryUpper)
      || barcode.toUpperCase().includes(queryUpper)
      || itemCode.toUpperCase().includes(queryUpper);
    if (!matched) continue;
    stickers.push({
      barcode: barcode || `${lotNo}${takaNo}${colour}`,
      itemCode,
      lotNo,
      takaNo,
      colour,
      mtrs: round2_(stock),
      mill: String(row[9] ?? "").trim(),
      billNo,
    });
    if (stickers.length >= 120) break;
  }
  return stickers.length
    ? {
        status: "SUCCESS",
        mode: "TAKA",
        message: `Loaded ${stickers.length} Taka roll(s) for '${query}'.`,
        stickers,
      }
    : { status: "ERROR", message: `No active Taka stickers found for '${query}'.` };
}

