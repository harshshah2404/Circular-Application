import type { AccessEntry } from "@/lib/access-control";
import type { GreigeQualityMap } from "@/lib/greige-types";

export interface AddPartyPayload {
  partyName: string;
  packType?: string;
  contactNo?: string;
}

export type AddPartyResult =
  | {
      status: "SUCCESS";
      message: string;
      parties: string[];
      partyPackMap: Record<string, string>;
    }
  | { status: "ERROR"; message: string };

export interface AddQualityPayload {
  finishedQuality: string;
  merchantName?: string;
  greigeQuality?: string;
}

export type AddQualityResult =
  | {
      status: "SUCCESS";
      message: string;
      qualities: string[];
      greigeQualities: GreigeQualityMap[];
      merchantMap: Record<string, { merchant: string }>;
    }
  | { status: "ERROR"; message: string };

export interface MasterDataViewState {
  status: "SUCCESS" | "ERROR";
  message?: string;
  parties: string[];
  partyPackMap: Record<string, string>;
  qualities: string[];
  greigeQualities: GreigeQualityMap[];
  merchantMap: Record<string, { merchant: string }>;
}

export interface MasterDataBootstrap {
  reference: MasterDataViewState;
  accessEntries: AccessEntry[];
  accessError?: string;
}
