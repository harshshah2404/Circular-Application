export type AccessRole = "Admin" | "Management" | "Floor" | "Unauthorized";

export interface OpenWeaverPO {
  poNum: string;
  date: string;
  weaver: string;
  quality: string;
  expectedFg: string;
  orderedQty: number;
  receivedQty: number;
  rate: number;
  balance: number;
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

export interface GreigeQualityMap {
  greige: string;
  finished: string;
}

export interface ReferenceMaps {
  greigeToFg: Record<string, string>;
  greigeToFgUpper: Record<string, string>;
  partyPackMap: Record<string, string>;
  merchantMap: Record<string, { merchant: string }>;
  greigeQualities: GreigeQualityMap[];
  parties: string[];
  qualities: string[];
}

export interface GreigeBootstrap {
  status: "SUCCESS" | "ERROR";
  message?: string;
  email: string;
  role: AccessRole;
  openWeaverPOs: OpenWeaverPO[];
  openMillJobs: OpenMillJob[];
  mills: string[];
  greigeQualities: GreigeQualityMap[];
  qualities: string[];
  nextPoNum: string;
}

export interface CreateWeaverPOPayload {
  poNum?: string;
  date?: string;
  weaver: string;
  greigeQuality: string;
  orderedQty: number;
  rate: number;
}

export interface SubmitGreigePayload {
  poNum: string;
  invoice: string;
  mtrs: number;
  mill: string;
  dyeingRate: number;
  fgLotNo: string;
  date?: string;
  weaver?: string;
  quality?: string;
  rate?: number;
  expectedFg?: string;
}

export type GreigeActionResponse =
  | {
      status: "SUCCESS";
      message: string;
      poNum?: string;
      rmLotId?: string;
      fgLotNo?: string;
      openWeaverPOs: OpenWeaverPO[];
      openMillJobs: OpenMillJob[];
      nextPoNum: string;
    }
  | {
      status: "ERROR" | "PARTIAL_SUCCESS";
      message: string;
      completedStep?: "RM_TRACKER_APPEND" | "PO_LEDGER_UPDATE";
      openWeaverPOs?: OpenWeaverPO[];
      openMillJobs?: OpenMillJob[];
      nextPoNum?: string;
      rmLotId?: string;
      fgLotNo?: string;
    };
