import type { AccessRole, ReferenceMaps } from "@/lib/greige-types";

export interface TakaSplit {
  colour: string;
  mtrs: number;
}

export interface TakaSticker {
  barcode: string;
  itemCode: string;
  lotNo: string;
  takaNo: string;
  colour: string;
  mtrs: number;
  mill?: string;
  billNo?: string;
}

export interface PuthaSticker {
  orderId: string;
  merchantName: string;
  itemCode: string;
  itemDisplay: string;
  width: string;
  labelType: "SHADE NO" | "DESIGN NO";
  colour: string;
  shadeDisplay: string;
  mtrs: number;
  lotNo: string;
  takaNo: string;
  partyName: string;
  barcode: string;
}

export interface OpenMillJob {
  issueDate: string;
  mill: string;
  rmLotId: string;
  greigeMtrs: number;
  fgQuality: string;
  dyeingRate: number;
  rmRate: number;
  fgLotNo: string;
}

export interface RecentLotSummary {
  lotNo: string;
  itemCode: string;
  mill: string;
  billNo: string;
  takaCount: number;
  totalMtrs: number;
}

export interface FinishedGoodsBootstrap {
  status: "SUCCESS" | "ERROR";
  message?: string;
  email: string;
  role: AccessRole;
  openMillJobs: OpenMillJob[];
  recentLots: RecentLotSummary[];
  mills: string[];
  qualities: string[];
}

export interface SubmitFGPayload {
  rmLotId: string;
  fgLotNo: string;
  billNo: string;
  date?: string;
  mill?: string;
  fgQuality?: string;
  splits: string;
}

export interface DirectFGRowInput {
  itemCode: string;
  colour: string;
  lotNo: string;
  lengths: string;
}

export interface SubmitDirectFGPayload {
  mill: string;
  billNo: string;
  date?: string;
  rate: number;
  rows?: DirectFGRowInput[];
  lotNo?: string;
  rmLotId?: string;
  itemCode?: string;
  splits?: string;
  fgQuality?: string;
}

export interface SearchStickersPayload {
  query: string;
  mode: "TAKA" | "PUTHA";
  includeZero?: boolean;
}

export interface MatchedMillJob {
  rmLotId: string;
  lotNo: string;
  jobClosed: boolean;
  retainedPendingMtrs: number;
}

export type FinishedGoodsActionResponse =
  | {
      status: "SUCCESS";
      message: string;
      matchedMillJob?: boolean;
      rmLotId?: string;
      jobClosed?: boolean;
      retainedPendingMtrs?: number;
      stickers: TakaSticker[];
      shrinkagePct?: number;
      landedCost?: number;
      matchedJobs?: MatchedMillJob[];
      totalTakas?: number;
      totalMtrs?: number;
      openMillJobs?: OpenMillJob[];
      recentLots?: RecentLotSummary[];
    }
  | { status: "ERROR"; message: string };

export type StickerSearchResponse =
  | {
      status: "SUCCESS";
      mode: "TAKA";
      message: string;
      stickers: TakaSticker[];
    }
  | {
      status: "SUCCESS";
      mode: "PUTHA";
      message: string;
      puthaStickers: PuthaSticker[];
    }
  | { status: "ERROR"; message: string };

export type FinishedGoodsReference = ReferenceMaps;
