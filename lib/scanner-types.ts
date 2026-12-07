export type OrderLineState = "OPEN" | "STAGED" | "DISCARD";
export type ScannerRole = "Admin" | "Management" | "Floor" | "Unauthorized";

export interface SmartRoll {
  sheetRow: number;
  barcode: string;
  itemCode: string;
  colour: string;
  stock: number;
  lotNo: string;
  takaNo: string;
  mill: string;
  billNo: string;
  billDate: string;
}

export interface RollOrderReference {
  stage: "Staged" | "Allotted" | "Shipped";
  orderId: string;
  partyName: string;
  mtrs: number;
}

export interface RollLookupDetail extends SmartRoll {
  origQty: number;
  cuts: string[];
  orderRefs: RollOrderReference[];
}

export interface OpenOrderSummary {
  orderId: string;
  partyName: string;
  packType: string;
  clientOrderId: string;
  date: string;
  openLines: number;
  stagedLines: number;
  totalQty: number;
}

export interface OrderLineItem {
  sheetRow: number;
  orderId: string;
  clientOrderId: string;
  itemCode: string;
  colour: string;
  qty: number;
  lotNo: string;
  takaNo: string;
  actualMtrs: number;
  partyName: string;
  packType: string;
  barcode: string;
  date: string;
  price: number | null;
  state: OrderLineState;
}

export interface AllottedLineItem {
  sheetRow: number;
  orderId: string;
  clientOrderId: string;
  itemCode: string;
  colour: string;
  qty: number;
  lotNo: string;
  takaNo: string;
  actualMtrs: number;
  partyName: string;
  packType: string;
  barcode: string;
  date: string;
  action: string;
  price: number | null;
}

export interface AllottedActionItem {
  sheetRow: number;
  action: string;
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

export interface PendingDispatchRow {
  sheetRow: number;
  orderId: string;
  itemCode: string;
  colour: string;
  actualMtrs: number;
  lotNo: string;
  takaNo: string;
  partyName: string;
  barcode: string;
  date: string;
}

export interface DispatchSlipLine {
  sheetRow: number;
  orderId: string;
  clientOrderId: string;
  partyName: string;
  itemCode: string;
  colour: string;
  lotNo: string;
  takaNo: string;
  mtrs: number;
  barcode: string;
}

export interface DispatchSlip {
  slipNo: string;
  date: string;
  dateUpper: string;
  partyName: string;
  systemOrders: string;
  clientOrders: string;
  totalTakas: number;
  totalMtrs: number;
  qualities: Record<string, DispatchSlipLine[]>;
}

export interface ScannerData {
  status: "SUCCESS";
  openOrders: OpenOrderSummary[];
  orderLines: OrderLineItem[];
  stagedCount: number;
  discardCount: number;
  allottedLines: AllottedLineItem[];
  pendingDispatchCount: number;
  pendingDispatchPreview: PendingDispatchRow[];
}

export type ScannerDataResult =
  | ScannerData
  | { status: "ERROR"; message: string };

export type LookupRollResult =
  | { status: "SUCCESS"; roll: RollLookupDetail }
  | { status: "ERROR"; message: string };

export type LookupRollsBatchResult =
  | {
      status: "SUCCESS";
      results: Record<string, { status: "SUCCESS"; roll: SmartRoll } | { status: "ERROR"; message: string }>;
    }
  | { status: "ERROR"; message: string };

export interface CutConfirmMatch {
  token: string;
  barcode: string;
  itemCode: string;
  colour: string;
  rollStock: number;
  orderQty: number;
  sheetRow: number;
}

export interface PartialFulfillmentOrder {
  orderId: string;
  partyName: string;
  staged: number;
  open: number;
  discard: number;
}

export type ScanOrderCutResult =
  | {
      status: "SUCCESS";
      message: string;
      assignedCount: number;
      failedBarcodes: string[];
      remnantWarning?: boolean;
      remainingOnRoll?: number;
      assigned?: Array<{ barcode: string; colour: string; cutMtrs: number; remainingOnRoll: number; splitShortage: number }>;
      errors?: string[];
    }
  | {
      status: "PARTIAL_SUCCESS";
      message: string;
      assignedCount: number;
      assigned: Array<{ barcode: string; colour: string; cutMtrs: number; remainingOnRoll: number; splitShortage: number }>;
      failedBarcodes: string[];
      errors: string[];
      remnantWarning: boolean;
    }
  | {
      status: "CUT_CONFIRM";
      message: string;
      isMulti: boolean;
      matches: CutConfirmMatch[];
      previewErrors: string[];
      suggestedCut: number | null;
      orderQty: number;
      rollStock: number;
    }
  | {
      status: "VARIANCE_CONFIRM";
      message: string;
      shortage: number;
      orderQty: number;
      actualCut: number;
      orderId: string;
      sheetRow: number;
      roll: SmartRoll;
    }
  | {
      status: "ERROR";
      message: string;
      errors?: string[];
      failedBarcodes?: string[];
    };

export type ScanOrderCutActionResult = ScanOrderCutResult & {
  scannerData: ScannerDataResult;
};

export type ProcessBatchResult =
  | { status: "PARTIAL_CONFIRM"; message: string; partialOrders: PartialFulfillmentOrder[] }
  | { status: "SUCCESS"; message: string }
  | { status: "ERROR"; message: string };

export type ProcessBatchActionResult = ProcessBatchResult & {
  scannerData: ScannerDataResult;
};

export type ScannerMutationResult = {
  status: "SUCCESS" | "ERROR";
  message: string;
  scannerData: ScannerDataResult;
};

export interface ProcessAllottedResult {
  status: "SUCCESS" | "ERROR";
  message: string;
  puthaStickers: PuthaSticker[];
  scannerData: ScannerDataResult;
}

export interface GenerateDispatchSlipResult {
  status: "SUCCESS" | "ERROR";
  message: string;
  slips: DispatchSlip[];
  scannerData: ScannerDataResult;
}
