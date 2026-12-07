export type AgeingBucketKey = "0_30" | "31_60" | "61_90" | "90_PLUS";

export interface AnalyticsKpis {
  totalStockMtrs: number;
  totalTakas: number;
  totalOpenDemand: number;
  openOrderCount: number;
  totalAllottedMtrs: number;
  millWipMtrs: number;
  totalLandedValue: number;
  valuedMtrs: number;
}

export interface AgeingBucket {
  label: string;
  mtrs: number;
  takas: number;
}

export interface AgeingBuckets {
  "0_30": AgeingBucket;
  "31_60": AgeingBucket;
  "61_90": AgeingBucket;
  "90_PLUS": AgeingBucket;
}

export interface QualityAnalyticsRow {
  itemCode: string;
  stockMtrs: number;
  takas: number;
  openDemand: number;
  allottedMtrs: number;
  b0_30: number;
  b31_60: number;
  b61_90: number;
  b90_plus: number;
  netFree: number;
}

export interface ShadeAnalyticsRow {
  itemCode: string;
  colour: string;
  stockMtrs: number;
  takas: number;
  openDemand: number;
  allottedMtrs: number;
  netFree: number;
  avgLandedCost: number;
}

export interface AgedLotRow {
  lotNo: string;
  itemCode: string;
  mill: string;
  billDate: string;
  ageDays: number;
  bucket: AgeingBucketKey;
  takas: number;
  mtrs: number;
}

export interface AnalyticsData {
  status: "SUCCESS";
  kpis: AnalyticsKpis;
  buckets: AgeingBuckets;
  qualityPivot: QualityAnalyticsRow[];
  shadePivot: ShadeAnalyticsRow[];
  top10PriorityQualities: QualityAnalyticsRow[];
  top10ExcessQualities: QualityAnalyticsRow[];
  top10PriorityShades: ShadeAnalyticsRow[];
  top10ExcessShades: ShadeAnalyticsRow[];
  agedLots: AgedLotRow[];
}

export type AnalyticsResult =
  | AnalyticsData
  | {
      status: "ERROR";
      code: "MISSING_SHEETS" | "SHEETS_UNAVAILABLE";
      message: string;
    };
