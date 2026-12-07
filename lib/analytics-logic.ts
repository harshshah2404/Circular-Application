import {
  fmtDate_,
  normalizeColourCode_,
  num_,
  parseAnyDate_,
  round2_,
  type SheetRow,
} from "@/lib/helpers";
import { compareAlphaAsc, compareShadeNatural } from "@/lib/inventory-pivot";
import type {
  AgeingBucketKey,
  AgeingBuckets,
  AnalyticsData,
  AgedLotRow,
  QualityAnalyticsRow,
  ShadeAnalyticsRow,
} from "@/lib/analytics-types";

type QualityAggregate = Omit<QualityAnalyticsRow, "netFree">;

interface ShadeAggregate extends Omit<ShadeAnalyticsRow, "netFree" | "avgLandedCost"> {
  landedCostSum: number;
  costedMtrs: number;
}

function getBucketKey(ageDays: number): AgeingBucketKey {
  if (ageDays <= 30) return "0_30";
  if (ageDays <= 60) return "31_60";
  if (ageDays <= 90) return "61_90";
  return "90_PLUS";
}

export function buildAnalyticsData(
  inventoryRows: readonly SheetRow[],
  orderRows: readonly SheetRow[],
  allottedRows: readonly SheetRow[],
  jobWorkRows: readonly SheetRow[],
  now = new Date(),
): AnalyticsData {
  let totalStockMtrs = 0;
  let totalTakas = 0;
  let totalLandedValue = 0;
  let valuedMtrs = 0;
  let totalOpenDemand = 0;
  let totalAllottedMtrs = 0;
  let millWipMtrs = 0;

  const buckets: AgeingBuckets = {
    "0_30": { label: "0–30 Days", mtrs: 0, takas: 0 },
    "31_60": { label: "31–60 Days", mtrs: 0, takas: 0 },
    "61_90": { label: "61–90 Days", mtrs: 0, takas: 0 },
    "90_PLUS": { label: "90+ Days", mtrs: 0, takas: 0 },
  };
  const lotAgeMap = new Map<string, AgedLotRow>();
  const shadeMap = new Map<string, ShadeAggregate>();
  const qualityMap = new Map<string, QualityAggregate>();
  const openOrderIds = new Set<string>();

  function ensureShade(itemCode: string, colour: string): ShadeAggregate {
    const key = `${itemCode}||${colour}`;
    let shade = shadeMap.get(key);
    if (!shade) {
      shade = {
        itemCode,
        colour,
        stockMtrs: 0,
        takas: 0,
        openDemand: 0,
        allottedMtrs: 0,
        landedCostSum: 0,
        costedMtrs: 0,
      };
      shadeMap.set(key, shade);
    }
    if (!qualityMap.has(itemCode)) {
      qualityMap.set(itemCode, {
        itemCode,
        stockMtrs: 0,
        takas: 0,
        openDemand: 0,
        allottedMtrs: 0,
        b0_30: 0,
        b31_60: 0,
        b61_90: 0,
        b90_plus: 0,
      });
    }
    return shade;
  }

  for (let index = 1; index < inventoryRows.length; index += 1) {
    const row = inventoryRows[index];
    const stock = round2_(num_(row[3]));
    if (stock <= 0) continue;

    const itemCode = String(row[1] || "Unclassified").trim();
    const colour = normalizeColourCode_(row[2]);
    const lotNo = String(row[4] || "-").trim();
    const mill = String(row[9] || row[6] || "-").trim();
    const billDate = parseAnyDate_(row[11]);
    const landedCost = num_(row[17]);

    totalStockMtrs = round2_(totalStockMtrs + stock);
    totalTakas += 1;
    if (landedCost > 0) {
      totalLandedValue = round2_(totalLandedValue + stock * landedCost);
      valuedMtrs = round2_(valuedMtrs + stock);
    }

    const ageDays = billDate
      ? Math.max(0, Math.floor((now.getTime() - billDate.getTime()) / 86400000))
      : 45;
    const bucketKey = getBucketKey(ageDays);
    buckets[bucketKey].mtrs = round2_(buckets[bucketKey].mtrs + stock);
    buckets[bucketKey].takas += 1;

    const shade = ensureShade(itemCode, colour);
    shade.stockMtrs = round2_(shade.stockMtrs + stock);
    shade.takas += 1;
    if (landedCost > 0) {
      shade.landedCostSum += stock * landedCost;
      shade.costedMtrs += stock;
    }

    const quality = qualityMap.get(itemCode);
    if (quality) {
      quality.stockMtrs = round2_(quality.stockMtrs + stock);
      quality.takas += 1;
      if (bucketKey === "0_30") quality.b0_30 = round2_(quality.b0_30 + stock);
      else if (bucketKey === "31_60") quality.b31_60 = round2_(quality.b31_60 + stock);
      else if (bucketKey === "61_90") quality.b61_90 = round2_(quality.b61_90 + stock);
      else quality.b90_plus = round2_(quality.b90_plus + stock);
    }

    const existingLot = lotAgeMap.get(lotNo);
    if (!existingLot) {
      lotAgeMap.set(lotNo, {
        lotNo,
        itemCode,
        mill,
        billDate: billDate ? fmtDate_(billDate, "dd-MMM-yyyy") : "Legacy Stock",
        ageDays,
        bucket: bucketKey,
        takas: 1,
        mtrs: stock,
      });
    } else {
      existingLot.takas += 1;
      existingLot.mtrs = round2_(existingLot.mtrs + stock);
      if (ageDays > existingLot.ageDays) existingLot.ageDays = ageDays;
    }
  }

  for (let index = 1; index < orderRows.length; index += 1) {
    const row = orderRows[index];
    const orderId = String(row[0] || "").trim();
    const billCode = String(row[9] || "").trim();
    const itemCode = String(row[2] || "").trim();
    if (!orderId || !itemCode || billCode.toUpperCase() === "D") continue;
    if (billCode) continue;

    const colour = normalizeColourCode_(row[3]);
    const quantity = round2_(num_(row[4]));
    totalOpenDemand = round2_(totalOpenDemand + quantity);
    openOrderIds.add(orderId);
    const shade = ensureShade(itemCode, colour);
    shade.openDemand = round2_(shade.openDemand + quantity);
    const quality = qualityMap.get(itemCode);
    if (quality) quality.openDemand = round2_(quality.openDemand + quantity);
  }

  for (let index = 1; index < allottedRows.length; index += 1) {
    const row = allottedRows[index];
    const itemCode = String(row[2] || "").trim();
    if (!String(row[0] || "").trim() || !itemCode) continue;

    const colour = normalizeColourCode_(row[3]);
    const metres = round2_(num_(row[7] || row[4]));
    totalAllottedMtrs = round2_(totalAllottedMtrs + metres);
    const shade = ensureShade(itemCode, colour);
    shade.allottedMtrs = round2_(shade.allottedMtrs + metres);
    const quality = qualityMap.get(itemCode);
    if (quality) quality.allottedMtrs = round2_(quality.allottedMtrs + metres);
  }

  for (let index = 1; index < jobWorkRows.length; index += 1) {
    const row = jobWorkRows[index];
    if (String(row[7] || "").trim().toLowerCase() === "pending") {
      millWipMtrs = round2_(millWipMtrs + num_(row[3]));
    }
  }

  const shadePivotAll: ShadeAnalyticsRow[] = [...shadeMap.values()]
    .map((shade) => ({
      itemCode: shade.itemCode,
      colour: shade.colour,
      stockMtrs: shade.stockMtrs,
      takas: shade.takas,
      openDemand: shade.openDemand,
      allottedMtrs: shade.allottedMtrs,
      netFree: round2_(shade.stockMtrs - shade.openDemand),
      avgLandedCost: shade.costedMtrs > 0
        ? round2_(shade.landedCostSum / shade.costedMtrs)
        : 0,
    }))
    .sort((a, b) => {
      if (a.netFree !== b.netFree) return a.netFree - b.netFree;
      if (b.openDemand !== a.openDemand) return b.openDemand - a.openDemand;
      const itemCompare = compareAlphaAsc(a.itemCode, b.itemCode);
      return itemCompare !== 0 ? itemCompare : compareShadeNatural(a.colour, b.colour);
    });

  const qualityPivot: QualityAnalyticsRow[] = [...qualityMap.values()]
    .map((quality) => ({
      ...quality,
      netFree: round2_(quality.stockMtrs - quality.openDemand),
    }))
    .sort((a, b) => {
      if (a.netFree !== b.netFree) return a.netFree - b.netFree;
      if (b.openDemand !== a.openDemand) return b.openDemand - a.openDemand;
      return compareAlphaAsc(a.itemCode, b.itemCode);
    });

  const excessQualitySort = (a: QualityAnalyticsRow, b: QualityAnalyticsRow) => {
    if (b.netFree !== a.netFree) return b.netFree - a.netFree;
    return b.stockMtrs - a.stockMtrs;
  };
  const excessShadeSort = (a: ShadeAnalyticsRow, b: ShadeAnalyticsRow) => {
    if (b.netFree !== a.netFree) return b.netFree - a.netFree;
    return b.stockMtrs - a.stockMtrs;
  };

  return {
    status: "SUCCESS",
    kpis: {
      totalStockMtrs,
      totalTakas,
      totalOpenDemand,
      openOrderCount: openOrderIds.size,
      totalAllottedMtrs,
      millWipMtrs,
      totalLandedValue: round2_(totalLandedValue),
      valuedMtrs,
    },
    buckets,
    qualityPivot,
    shadePivot: shadePivotAll.slice(0, 1200),
    top10PriorityQualities: qualityPivot.slice(0, 10),
    top10ExcessQualities: [...qualityPivot].sort(excessQualitySort).slice(0, 10),
    top10PriorityShades: shadePivotAll.slice(0, 10),
    top10ExcessShades: [...shadePivotAll].sort(excessShadeSort).slice(0, 10),
    agedLots: [...lotAgeMap.values()]
      .sort((a, b) => b.ageDays - a.ageDays)
      .slice(0, 80),
  };
}
