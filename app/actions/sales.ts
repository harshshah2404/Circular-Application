"use server";

import { revalidatePath, revalidateTag, updateTag } from "next/cache";
import { requireRole, shouldMaskRates } from "@/lib/access-control";
import { INVENTORY_CACHE_TAG, INVENTORY_PIVOT_CACHE_TAG } from "@/lib/inventory-pivot-data";
import { SCANNER_CACHE_TAG } from "@/lib/scanner-data";
import { loadSalesBootstrap_, loadSalesData_, loadOrderTracker_ } from "@/lib/sales-data";
import { SALES_CACHE_TAG, SALES_TRACKER_CACHE_TAG } from "@/lib/sales-cache";
import {
  generatePickSlips_,
  getSaleOrderPdf_,
  reconcileInvoices_,
  submitSalesOrder_,
} from "@/lib/sales-operations";
import type {
  GeneratePickSlipPayload,
  GeneratePickSlipResponse,
  GetSaleOrderPdfResult,
  ReconcileInvoiceItem,
  ReconcileInvoicesResult,
  SalesBootstrap,
  SaleOrderDoc,
  SearchOrderTrackerResponse,
  SubmitSalesOrderPayload,
  SubmitSalesOrderResponse,
  TrackedOrderResult,
} from "@/lib/sales-types";

const SALES_ROLES = ["Admin", "Management", "Floor"] as const;

function invalidateSalesCaches_(): void {
  const tags = [
    SALES_CACHE_TAG,
    SALES_TRACKER_CACHE_TAG,
    SCANNER_CACHE_TAG,
    INVENTORY_CACHE_TAG,
    INVENTORY_PIVOT_CACHE_TAG,
  ];
  for (const tag of tags) {
    updateTag(tag);
    revalidateTag(tag, "max");
  }
  for (const path of ["/sales", "/scanner", "/"]) revalidatePath(path);
}

function actionError_(label: string, error: unknown): string {
  console.error(label, error);
  if (error instanceof Error && error.message.startsWith("Required Google Sheets tab")) {
    return error.message;
  }
  return "The Sales action could not be completed. Check the Google Sheets connection and try again.";
}

async function refreshedSalesData_() {
  try {
    return await loadSalesData_();
  } catch (error) {
    console.error("Could not refresh Sales data after an action.", error);
    return null;
  }
}

export async function refreshSalesDataAction(): Promise<SalesBootstrap> {
  const context = await requireRole([...SALES_ROLES]);
  try {
    updateTag(SALES_CACHE_TAG);
    revalidateTag(SALES_CACHE_TAG, "max");
    updateTag(SALES_TRACKER_CACHE_TAG);
    revalidateTag(SALES_TRACKER_CACHE_TAG, "max");
    revalidatePath("/sales");
    return await loadSalesBootstrap_(context.role);
  } catch (error) {
    return {
      status: "ERROR",
      message: actionError_("Could not refresh Sales data.", error),
      role: context.role,
      salesData: { nextOrderId: 2135, openOrders: [], uninvoicedSlips: [] },
      parties: [],
      qualities: [],
    };
  }
}

export async function submitSalesOrderAction(
  payload: SubmitSalesOrderPayload,
): Promise<SubmitSalesOrderResponse> {
  const context = await requireRole([...SALES_ROLES]);
  const safePayload = shouldMaskRates(context.role)
    ? {
      ...payload,
      items: Array.isArray(payload?.items)
        ? payload.items.map((item) => ({ ...item, rate: 0 }))
        : [],
    }
    : payload;
  let operation: Awaited<ReturnType<typeof submitSalesOrder_>>;
  try {
    operation = await submitSalesOrder_(safePayload);
  } catch (error) {
    return { status: "ERROR", message: actionError_("Could not save Sales Order.", error) };
  }
  if (operation.status === "ERROR") {
    return { status: "ERROR", message: operation.message };
  }

  invalidateSalesCaches_();
  const salesData = await refreshedSalesData_();
  if (!salesData) {
    return {
      status: "ERROR",
      message: `Order #${operation.orderId} was saved, but refreshed Sales data could not be loaded. Refresh before retrying.`,
      orderId: operation.orderId,
    };
  }
  return {
    status: "SUCCESS",
    message: operation.message,
    orderId: operation.orderId,
    nextOrderId: salesData.nextOrderId,
    saleOrderDoc: operation.saleOrderDoc,
    salesData,
  };
}

export async function searchOrderTrackerAction(
  payload: { query: string },
): Promise<SearchOrderTrackerResponse> {
  const context = await requireRole([...SALES_ROLES]);
  const query = String(payload?.query ?? "").trim();
  try {
    const result = await loadOrderTracker_(query);
    if (result.status !== "SUCCESS" || !shouldMaskRates(context.role)) return result;
    return {
      ...result,
      orders: result.orders.map(maskTrackedOrderRates_),
    };
  } catch (error) {
    return {
      status: "ERROR",
      message: actionError_("Order Tracker search failed.", error),
      orders: [],
    };
  }
}

function maskTrackedOrderRates_(order: TrackedOrderResult): TrackedOrderResult {
  return {
    ...order,
    lines: order.lines.map((line) => ({ ...line, rate: null })),
    saleOrderDoc: {
      ...order.saleOrderDoc,
      groups: order.saleOrderDoc.groups.map((group) => ({ ...group, rate: 0 })),
    },
  };
}

export async function generatePickSlipAction(
  payload: GeneratePickSlipPayload,
): Promise<GeneratePickSlipResponse> {
  await requireRole([...SALES_ROLES]);
  let operation: Awaited<ReturnType<typeof generatePickSlips_>>;
  try {
    operation = await generatePickSlips_(payload);
  } catch (error) {
    return { status: "ERROR", message: actionError_("Pick Slip generation failed.", error) };
  }
  if (operation.status === "DUPLICATE_PICK_CONFIRM") {
    const salesData = await refreshedSalesData_();
    return salesData
      ? { ...operation, salesData }
      : { status: "ERROR", message: `${operation.message} Sales data could not be refreshed; use Refresh data.` };
  }
  if (operation.status === "ERROR") return operation;

  invalidateSalesCaches_();
  const salesData = await refreshedSalesData_();
  if (!salesData) {
    return {
      status: "ERROR",
      message: "Pick Slips were generated, but refreshed Sales data could not be loaded. Refresh before retrying.",
    };
  }
  return { ...operation, salesData };
}

export async function reconcileInvoicesAction(
  payload: { updates: ReconcileInvoiceItem[] },
): Promise<ReconcileInvoicesResult> {
  await requireRole([...SALES_ROLES]);
  let operation: Awaited<ReturnType<typeof reconcileInvoices_>>;
  try {
    operation = await reconcileInvoices_(payload?.updates ?? []);
  } catch (error) {
    return { status: "ERROR", message: actionError_("Invoice reconciliation failed.", error) };
  }
  if (operation.status === "ERROR") return operation;

  invalidateSalesCaches_();
  const salesData = await refreshedSalesData_();
  if (!salesData) {
    return {
      status: "ERROR",
      message: "Invoices were reconciled, but refreshed Sales data could not be loaded. Refresh before retrying.",
    };
  }
  return { ...operation, salesData };
}

export async function getSaleOrderPdfAction(
  payload: { orderId: string; saleOrderDoc?: SaleOrderDoc },
): Promise<GetSaleOrderPdfResult> {
  const context = await requireRole([...SALES_ROLES]);
  try {
    return await getSaleOrderPdf_(
      payload?.orderId ?? "",
      payload?.saleOrderDoc,
      shouldMaskRates(context.role),
    );
  } catch (error) {
    return {
      status: "ERROR",
      message: actionError_("Sale Order print view could not be prepared.", error),
      orderId: String(payload?.orderId ?? ""),
      pdfUrl: "",
      pdfFileName: "",
      reusedExisting: false,
      htmlContent: "",
    };
  }
}
