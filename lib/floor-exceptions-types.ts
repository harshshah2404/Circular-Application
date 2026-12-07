import type { TakaSticker } from "@/lib/finished-goods-types";

export type FentMode = "FULL" | "END" | "MIDDLE";

export interface ProcessFentPayload {
  barcode: string;
  mode: FentMode;
  fentMtrs?: number;
  goodPieces?: string;
}

export interface SendToRefinishPayload {
  barcode: string;
  rfMill?: string;
  rfMtrs?: number;
}

export interface CustomerReturnPayload {
  partyName: string;
  itemCode: string;
  colour: string;
  mtrs: number;
  reason?: string;
  lotNo?: string;
  date?: string;
}

export interface FloorExceptionResult {
  status: "SUCCESS" | "ERROR";
  message: string;
  stickers?: TakaSticker[];
}

export interface FloorExceptionBootstrap {
  status: "SUCCESS" | "ERROR";
  message?: string;
  mills: string[];
  qualities: string[];
  parties: string[];
}

export type { TakaSticker };
