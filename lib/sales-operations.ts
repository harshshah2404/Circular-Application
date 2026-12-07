import "server-only";

import { getGoogleSheetsConnection } from "@/lib/google-sheets";
import { fmtDate_, num_, round2_ } from "@/lib/helpers";
import { readReferenceMaps_ } from "@/lib/greige-reference";
import { buildPickSlipPlan_, buildReconciliationPlan_, buildSaleOrderPdfName_, buildSalesOrder_, renderSaleOrderPdfHtml_ } from "@/lib/sales-logic";
import { loadOrderTracker_, readSalesRanges_ } from "@/lib/sales-data";
import type {
  GeneratePickSlipPayload,
  PickSlip,
  ReconcileInvoiceItem,
  SaleOrderDoc,
  SubmitSalesOrderPayload,
} from "@/lib/sales-types";

const IMMUTABLE_HEADERS = [
  "Order ID",
  "Client Order ID",
  "Item Code",
  "Colours",
  "Qty",
  "Lot No",
  "Taka No",
  "Actual Mtrs",
  "Party Name",
  "Barcode",
  "Date",
  "Price/Mtr",
  "Saved PDF URL",
];

async function ensureOrdersImmutableSheet_(): Promise<void> {
  const { sheets, spreadsheetId } = getGoogleSheetsConnection();
  const metadata = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: "sheets(properties(title))",
  });
  const exists = (metadata.data.sheets ?? []).some(
    (sheet) => sheet.properties?.title === "Orders_Immutable",
  );
  if (!exists) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: [{ addSheet: { properties: { title: "Orders_Immutable" } } }],
      },
    });
  }
  const [rows] = await readSalesRanges_(["Orders_Immutable!A1:M"], {
    requiredSheets: ["Orders_Immutable"],
  });
  if (rows.length === 0) {
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: "Orders_Immutable!A1:M1",
      valueInputOption: "RAW",
      requestBody: { values: [IMMUTABLE_HEADERS] },
    });
  }
}

function isPayloadObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export type SubmitSalesOrderOperationResult =
  | { status: "SUCCESS"; message: string; orderId: string; saleOrderDoc: SaleOrderDoc }
  | { status: "ERROR"; message: string };

export async function submitSalesOrder_(
  payload: SubmitSalesOrderPayload,
): Promise<SubmitSalesOrderOperationResult> {
  if (!isPayloadObject(payload) || !Array.isArray(payload.items)) {
    return { status: "ERROR", message: "Please provide a valid sales order and at least one order line." };
  }
  const orderId = String(payload.orderId ?? "").trim();
  const partyName = String(payload.partyName ?? "").trim();
  const built = buildSalesOrder_({
    orderId,
    clientOrderId: String(payload.clientOrderId ?? ""),
    partyName,
    date: payload.date,
    items: payload.items,
  });
  if (built.status === "ERROR") return built;

  await ensureOrdersImmutableSheet_();
  const [orderRows, immutableRows] = await readSalesRanges_(
    ["Orders!A1:L", "Orders_Immutable!A1:M"],
    { requiredSheets: ["Orders", "Orders_Immutable"] },
  );
  if (orderRows.length === 0) {
    return { status: "ERROR", message: "The Orders sheet must have a header row before sales orders can be saved." };
  }
  if (!payload.appendExisting && orderRows.slice(1).some(
    (row) => String(row[0] ?? "").trim() === orderId,
  )) {
    return {
      status: "ERROR",
      message: `Order #${orderId} already exists in Orders. Increment the Order No or enable Append.`,
    };
  }

  const { sheets, spreadsheetId } = getGoogleSheetsConnection();
  const orderStartRow = Math.max(2, orderRows.length + 1);
  const immutableStartRow = Math.max(2, immutableRows.length + 1);
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: {
      valueInputOption: "USER_ENTERED",
      data: [
        {
          range: `Orders!A${orderStartRow}:L`,
          values: built.value.rows,
        },
        {
          range: `Orders_Immutable!A${immutableStartRow}:M`,
          values: built.value.immutableRows,
        },
      ],
    },
  });
  const { saleOrderDoc } = built.value;
  return {
    status: "SUCCESS",
    orderId,
    saleOrderDoc,
    message: `Order #${orderId} (${saleOrderDoc.totalShades} shade line(s), ${saleOrderDoc.grandQty}m) saved.`,
  };
}

export type GeneratePickSlipOperationResult =
  | { status: "SUCCESS"; message: string; pickSlips: PickSlip[] }
  | { status: "DUPLICATE_PICK_CONFIRM"; message: string; duplicates: Array<{ orderId: string; count: number }> }
  | { status: "ERROR"; message: string };

async function appendRows_(range: string, rows: unknown[][]): Promise<void> {
  if (!rows.length) return;
  const { sheets, spreadsheetId } = getGoogleSheetsConnection();
  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range,
    valueInputOption: "USER_ENTERED",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: rows },
  });
}

export async function generatePickSlips_(
  payload: GeneratePickSlipPayload,
): Promise<GeneratePickSlipOperationResult> {
  const orderIds = Array.isArray(payload?.orderIds)
    ? payload.orderIds.map((orderId) => String(orderId ?? "").trim()).filter(Boolean)
    : [];
  if (orderIds.length === 0) {
    return { status: "ERROR", message: "Please select at least one Order ID to generate a Pick Slip." };
  }
  const [orderRows, pickRows, inventoryRows] = await readSalesRanges_(
    ["Orders!A1:K", "Pick_Slip_Log!A1:G", "Inventory_Tracker!A1:F"],
    { requiredSheets: ["Orders", "Pick_Slip_Log", "Inventory_Tracker"] },
  );
  const reference = await readReferenceMaps_();
  const printedAt = fmtDate_(new Date(), "dd-MMM-yyyy HH:mm", "Asia/Kolkata");
  const plan = buildPickSlipPlan_(
    orderIds,
    Boolean(payload.allowReprint),
    orderRows,
    pickRows,
    inventoryRows,
    reference.partyPackMap,
    printedAt,
  );
  if (plan.duplicates.length && !payload.allowReprint) {
    return {
      status: "DUPLICATE_PICK_CONFIRM",
      message: `Pick Slip already printed previously for Order(s): ${plan.duplicates.map((item) => `#${item.orderId} (${item.count}x)`).join(", ")}. Generate versioned reprint?`,
      duplicates: plan.duplicates,
    };
  }
  if (plan.slips.length === 0) {
    return { status: "ERROR", message: "No active open lines found for selected Order ID(s)." };
  }
  await appendRows_("Pick_Slip_Log!A:G", plan.logRows);
  return {
    status: "SUCCESS",
    message: `Generated Pick Slip(s) for ${plan.slips.map((slip) => `#${slip.displayOrderNo}`).join(", ")}.`,
    pickSlips: plan.slips,
  };
}

export type ReconcileInvoicesOperationResult =
  | { status: "SUCCESS"; message: string }
  | { status: "ERROR"; message: string };

export async function reconcileInvoices_(
  updates: readonly ReconcileInvoiceItem[],
): Promise<ReconcileInvoicesOperationResult> {
  if (!Array.isArray(updates) || updates.length === 0) {
    return { status: "ERROR", message: "Please enter at least one ERP Invoice No to reconcile." };
  }
  const validUpdates = updates.filter(
    (update) => String(update.slipNo ?? "").trim() && String(update.erpInvoiceNo ?? "").trim(),
  );
  if (validUpdates.length === 0) {
    return { status: "ERROR", message: "Enter an ERP Invoice No for at least one Dispatch Slip." };
  }
  const [dispatchRows, shippedRows] = await readSalesRanges_(
    ["Dispatch_Slip_Log!A1:H", "Shipped_orders!A1:N"],
    { requiredSheets: ["Dispatch_Slip_Log", "Shipped_orders"] },
  );
  const plan = buildReconciliationPlan_(validUpdates, dispatchRows, shippedRows);
  const data: Array<{ range: string; values: unknown[][] }> = [...plan.dispatchUpdates];
  if (plan.shippedInvoiceColumn) {
    data.push({
      range: `Shipped_orders!N2:N${plan.shippedInvoiceColumn.length + 1}`,
      values: plan.shippedInvoiceColumn,
    });
  }
  if (data.length > 0) {
    const { sheets, spreadsheetId } = getGoogleSheetsConnection();
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: { valueInputOption: "USER_ENTERED", data },
    });
  }
  return {
    status: "SUCCESS",
    message: `Reconciled ${plan.stampedSlips} Dispatch Slip(s) and stamped ERP Invoice No across ${plan.stampedShipRows} Shipped_orders line(s).`,
  };
}

function maskSaleOrderDoc_(doc: SaleOrderDoc): SaleOrderDoc {
  return {
    ...doc,
    groups: doc.groups.map((group) => ({ ...group, rate: 0 })),
  };
}

function normalizeProvidedSaleOrderDoc_(value: unknown, orderId: string): SaleOrderDoc | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.groups)) return undefined;
  const groups: SaleOrderDoc["groups"] = [];
  for (const rawGroup of record.groups) {
    if (typeof rawGroup !== "object" || rawGroup === null) continue;
    const group = rawGroup as Record<string, unknown>;
    if (!Array.isArray(group.shades)) continue;
    const itemCode = String(group.itemCode ?? "").trim();
    const shades = group.shades.map((shade: unknown) => String(shade ?? "").trim()).filter(Boolean);
    const qtyPerShade = round2_(num_(group.qtyPerShade));
    if (!itemCode || !shades.length || qtyPerShade <= 0) continue;
    groups.push({
      slNo: groups.length + 1,
      itemCode,
      shades,
      qtyPerShade,
      rate: round2_(num_(group.rate)),
      subTotalQty: round2_(shades.length * qtyPerShade),
    });
  }
  if (!groups.length) return undefined;
  const totalShades = groups.reduce((total, group) => total + group.shades.length, 0);
  const grandQty = round2_(groups.reduce((total, group) => total + group.subTotalQty, 0));
  return {
    orderId,
    clientOrderId: String(record.clientOrderId ?? "").trim(),
    partyName: String(record.partyName ?? "").trim(),
    date: String(record.date ?? "").trim() || fmtDate_(new Date(), "dd-MMM-yyyy"),
    groups,
    totalShades,
    grandQty,
  };
}

export async function getSaleOrderPdf_(
  orderIdInput: string,
  providedDocInput: SaleOrderDoc | undefined,
  maskRates: boolean,
) {
  const orderId = String(orderIdInput ?? "").trim();
  const errorResult = (message: string) => ({
    status: "ERROR" as const,
    message,
    orderId,
    pdfUrl: "",
    pdfFileName: "",
    reusedExisting: false,
    htmlContent: "",
  });
  if (!orderId) return errorResult("Missing Order ID for Sale Order PDF lookup.");

  const [immutableRows] = await readSalesRanges_(["Orders_Immutable!A1:M"]);
  const savedRow = immutableRows.slice(1).find((row) => String(row[0] ?? "").trim() === orderId);
  const savedUrl = String(savedRow?.[12] ?? "").trim();
  const tracker = await loadOrderTracker_(orderId);
  const trackedDoc = tracker.status === "SUCCESS"
    ? tracker.orders.find((order) => order.orderId === orderId)?.saleOrderDoc
    : undefined;
  const providedDoc = normalizeProvidedSaleOrderDoc_(providedDocInput, orderId);
  const sourceDoc = trackedDoc
    ?? (providedDoc?.orderId === orderId ? providedDoc : undefined);
  if (!sourceDoc && !(savedUrl && /^https?:\/\//i.test(savedUrl) && !maskRates)) {
    return errorResult(`Order #${orderId} could not be found to fetch its Sale Order PDF.`);
  }

  const doc = sourceDoc && maskRates ? maskSaleOrderDoc_(sourceDoc) : sourceDoc;
  const pdfFileName = buildSaleOrderPdfName_(orderId, doc?.partyName ?? "ORDER");
  if (savedUrl && /^https?:\/\//i.test(savedUrl) && !maskRates) {
    return {
      status: "SUCCESS" as const,
      message: `Fetched saved Sale Order PDF for Order #${orderId}.`,
      orderId,
      pdfUrl: savedUrl,
      pdfFileName,
      reusedExisting: true,
      ...(doc ? { saleOrderDoc: doc } : {}),
      htmlContent: "",
    };
  }
  if (!doc) return errorResult(`Order #${orderId} could not be reconstructed for printing.`);
  return {
    status: "SUCCESS" as const,
    message: `Sale Order ${pdfFileName} is ready to print.`,
    orderId,
    pdfUrl: "",
    pdfFileName,
    reusedExisting: false,
    saleOrderDoc: doc,
    htmlContent: renderSaleOrderPdfHtml_(doc),
  };
}
