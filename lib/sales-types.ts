import type { AccessRole } from "@/lib/greige-types";

export interface SalesOpenOrder {
  orderId: string;
  clientOrderId: string;
  partyName: string;
  date: string;
  lineCount: number;
  openLines: number;
  totalQty: number;
  pickPrintCount: number;
}

export interface UninvoicedSlip {
  sheetRow: number;
  timestamp: string;
  slipNo: string;
  totalTakas: number;
  totalMtrs: number;
  systemOrders: string;
  clientOrders: string;
  partyName: string;
}

export interface SalesData {
  nextOrderId: number;
  openOrders: SalesOpenOrder[];
  uninvoicedSlips: UninvoicedSlip[];
}

export interface SalesBootstrap {
  status: "SUCCESS" | "ERROR";
  message?: string;
  role: AccessRole;
  salesData: SalesData;
  parties: string[];
  qualities: string[];
}

export interface SalesOrderItemInput {
  itemCode: string;
  colours: string;
  qty: number;
  rate: number;
}

export interface SubmitSalesOrderPayload {
  orderId: string;
  clientOrderId?: string;
  partyName: string;
  date?: string;
  appendExisting?: boolean;
  items: SalesOrderItemInput[];
}

export interface SaleOrderGroup {
  slNo: number;
  itemCode: string;
  shades: string[];
  qtyPerShade: number;
  rate: number;
  subTotalQty: number;
}

export interface SaleOrderDoc {
  orderId: string;
  clientOrderId: string;
  partyName: string;
  date: string;
  groups: SaleOrderGroup[];
  totalShades: number;
  grandQty: number;
}

export type TrackedOrderStage =
  | "OPEN"
  | "STAGED_CUT"
  | "DISCARD_PENDING"
  | "ALLOTTED"
  | "SHIPPED"
  | "DISCARDED";

export interface TrackedOrderLine {
  stage: TrackedOrderStage;
  itemCode: string;
  colour: string;
  orderQty: number;
  actualMtrs: number;
  lotNo: string;
  takaNo: string;
  barcode: string;
  rate: number | null;
  erpInvoice: string;
  date: string;
}

export interface TrackedOrderSlip {
  slipNo: string;
  erpInvoice: string;
  date: string;
}

export interface TrackedOrderResult {
  orderId: string;
  clientOrderId: string;
  partyName: string;
  date: string;
  slips: TrackedOrderSlip[];
  openMtrs: number;
  allottedMtrs: number;
  shippedMtrs: number;
  discardedMtrs: number;
  lines: TrackedOrderLine[];
  pdfUrl?: string;
  saleOrderDoc: SaleOrderDoc;
}

export type SubmitSalesOrderResponse =
  | {
      status: "SUCCESS";
      message: string;
      orderId: string;
      nextOrderId: number;
      saleOrderDoc: SaleOrderDoc;
      salesData: SalesData;
    }
  | {
      status: "ERROR";
      message: string;
      orderId?: string;
      nextOrderId?: number;
      salesData?: SalesData;
    };

export type SearchOrderTrackerResponse =
  | { status: "SUCCESS"; message: string; orders: TrackedOrderResult[] }
  | { status: "ERROR"; message: string; orders: [] };

export interface PickSlipLine {
  itemCode: string;
  colour: string;
  qty: number;
  stagedBarcode: string;
  suggestedRolls: string;
}

export interface PickSlip {
  orderId: string;
  clientOrderId: string;
  partyName: string;
  packType: string;
  orderDate: string;
  lines: PickSlipLine[];
  totalTargetQty: number;
  totalAvailableMatch: number;
  displayOrderNo: string;
  printedAt: string;
  statusLabel: "Fully Allocated" | "Partial Stock";
}

export interface DuplicatePickInfo {
  orderId: string;
  count: number;
}

export type GeneratePickSlipResponse =
  | {
      status: "SUCCESS";
      message: string;
      pickSlips: PickSlip[];
      salesData: SalesData;
    }
  | {
      status: "DUPLICATE_PICK_CONFIRM";
      message: string;
      duplicates: DuplicatePickInfo[];
      salesData: SalesData;
    }
  | { status: "ERROR"; message: string; salesData?: SalesData };

export interface GeneratePickSlipResult {
  status: "SUCCESS" | "DUPLICATE_PICK_CONFIRM" | "ERROR";
  message: string;
  pickSlips?: PickSlip[];
  duplicates?: DuplicatePickInfo[];
}

export interface ReconcileInvoiceItem {
  slipNo: string;
  systemOrders?: string;
  partyName?: string;
  erpInvoiceNo: string;
}

export type ReconcileInvoicesResult =
  | { status: "SUCCESS"; message: string; salesData: SalesData }
  | { status: "ERROR"; message: string; salesData?: SalesData };

export interface GetSaleOrderPdfResult {
  status: "SUCCESS" | "ERROR";
  message: string;
  orderId: string;
  pdfUrl: string;
  pdfFileName: string;
  reusedExisting: boolean;
  saleOrderDoc?: SaleOrderDoc;
  htmlContent: string;
}

export interface GeneratePickSlipPayload {
  orderIds: string[];
  allowReprint?: boolean;
}
