import {
  fmtDate_,
  normalizeColourCode_,
  num_,
  round2_,
  type SheetRow,
} from "@/lib/helpers";
import type {
  DuplicatePickInfo,
  PickSlip,
  ReconcileInvoiceItem,
  SaleOrderDoc,
  SaleOrderGroup,
  SalesData,
  SalesOpenOrder,
  SalesOrderItemInput,
  TrackedOrderLine,
  TrackedOrderResult,
  TrackedOrderSlip,
  UninvoicedSlip,
} from "@/lib/sales-types";

export function computeNextOrderId_(orderIdColumns: readonly (readonly SheetRow[])[]): number {
  let maxId = 2134;
  for (const rows of orderIdColumns) {
    for (const row of rows) {
      const raw = String(row[0] ?? "").trim().split("/")[0];
      const parsed = Number.parseInt(raw, 10);
      if (Number.isFinite(parsed) && parsed < 9000 && parsed > maxId) maxId = parsed;
    }
  }
  return maxId + 1;
}

export function buildSalesData_(
  orderRows: readonly SheetRow[],
  pickSlipRows: readonly SheetRow[],
  dispatchRows: readonly SheetRow[],
  nextOrderId: number,
): SalesData {
  const printCountMap = new Map<string, number>();
  for (const row of pickSlipRows) {
    const baseOrderId = String(row[0] ?? "").trim().split("/")[0];
    if (baseOrderId) {
      printCountMap.set(baseOrderId, (printCountMap.get(baseOrderId) ?? 0) + 1);
    }
  }

  const openByOrder = new Map<string, SalesOpenOrder>();
  for (let index = 1; index < orderRows.length; index += 1) {
    const row = orderRows[index];
    const orderId = String(row[0] ?? "").trim();
    const itemCode = String(row[2] ?? "").trim();
    const barcode = String(row[9] ?? "").trim();
    if (!orderId || !itemCode || barcode.toUpperCase() === "D") continue;

    let order = openByOrder.get(orderId);
    if (!order) {
      order = {
        orderId,
        clientOrderId: String(row[1] ?? "").trim(),
        partyName: String(row[8] ?? "").trim(),
        date: fmtDate_(row[10], "dd-MMM-yyyy"),
        lineCount: 0,
        openLines: 0,
        totalQty: 0,
        pickPrintCount: printCountMap.get(orderId) ?? 0,
      };
      openByOrder.set(orderId, order);
    }
    order.lineCount += 1;
    if (!barcode) order.openLines += 1;
    order.totalQty = round2_(order.totalQty + num_(row[4]));
  }

  const openOrders = [...openByOrder.values()].sort(
    (left, right) => (Number.parseInt(right.orderId, 10) || 0) - (Number.parseInt(left.orderId, 10) || 0),
  );
  const uninvoicedSlips: UninvoicedSlip[] = [];
  for (let index = dispatchRows.length - 1; index >= 1 && uninvoicedSlips.length < 40; index -= 1) {
    const row = dispatchRows[index];
    const slipNo = String(row[1] ?? "").trim();
    const invoiceNo = String(row[7] ?? "").trim();
    if (!slipNo || (invoiceNo && invoiceNo !== "-")) continue;
    uninvoicedSlips.push({
      sheetRow: index + 1,
      timestamp: fmtDate_(row[0], "dd-MMM-yyyy"),
      slipNo,
      totalTakas: num_(row[2]),
      totalMtrs: round2_(num_(row[3])),
      systemOrders: String(row[4] ?? "").trim(),
      clientOrders: String(row[5] ?? "").trim(),
      partyName: String(row[6] ?? "").trim(),
    });
  }

  return { nextOrderId, openOrders, uninvoicedSlips };
}

export interface BuiltSalesOrder {
  rows: unknown[][];
  immutableRows: unknown[][];
  saleOrderDoc: SaleOrderDoc;
}

export type BuildSalesOrderResult =
  | { status: "SUCCESS"; value: BuiltSalesOrder }
  | { status: "ERROR"; message: string };

export function buildSalesOrder_(
  payload: {
    orderId: string;
    clientOrderId?: string;
    partyName: string;
    date?: string;
    items: readonly SalesOrderItemInput[];
  },
): BuildSalesOrderResult {
  const orderId = String(payload.orderId ?? "").trim();
  const partyName = String(payload.partyName ?? "").trim();
  const clientOrderId = String(payload.clientOrderId ?? "").trim();
  const orderDate = fmtDate_(payload.date || new Date(), "dd-MMM-yyyy");
  if (!orderId || !partyName || !Array.isArray(payload.items) || payload.items.length === 0) {
    return { status: "ERROR", message: "Please enter Order No, Party Name, and at least one Quality line." };
  }

  const rows: unknown[][] = [];
  const groups: SaleOrderGroup[] = [];
  let totalShades = 0;
  let grandQty = 0;
  for (let index = 0; index < payload.items.length; index += 1) {
    const item = payload.items[index];
    const itemCode = String(item.itemCode ?? "").trim();
    const rawColours = String(item.colours ?? "");
    const shades = rawColours.split(",")
      .map((colour) => normalizeColourCode_(colour))
      .filter(Boolean);
    const qty = round2_(num_(item.qty));
    const rate = round2_(num_(item.rate));
    if (!itemCode || shades.length === 0 || qty <= 0) {
      return {
        status: "ERROR",
        message: `Order line ${index + 1} needs a Quality, at least one Shade, and a Quantity greater than zero.`,
      };
    }

    for (const shade of shades) {
      rows.push([
        orderId,
        clientOrderId,
        itemCode,
        shade,
        qty,
        "",
        "",
        "",
        partyName,
        "",
        orderDate,
        rate || "",
      ]);
      totalShades += 1;
      grandQty = round2_(grandQty + qty);
    }
    groups.push({
      slNo: groups.length + 1,
      itemCode,
      shades,
      qtyPerShade: qty,
      rate,
      subTotalQty: round2_(shades.length * qty),
    });
  }

  const saleOrderDoc: SaleOrderDoc = {
    orderId,
    clientOrderId,
    partyName,
    date: orderDate,
    groups,
    totalShades,
    grandQty,
  };
  return {
    status: "SUCCESS",
    value: {
      rows,
      immutableRows: rows.map((row) => [...row, ""]),
      saleOrderDoc,
    },
  };
}

interface TrackerSlipMapValue {
  slipNo: string;
  erpInvoice: string;
  date: string;
}

interface TrackerOrderBucket {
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
  immutableLines: Array<{ itemCode: string; colour: string; qty: number; rate: number }>;
  pdfUrl?: string;
}

function createSaleOrderDoc_(
  order: Pick<TrackerOrderBucket, "orderId" | "clientOrderId" | "partyName" | "date">,
  basis: readonly { itemCode: string; colour: string; qty: number; rate: number }[],
): SaleOrderDoc {
  const groups = new Map<string, SaleOrderGroup>();
  let totalShades = 0;
  let grandQty = 0;
  for (const line of basis) {
    const key = `${line.itemCode}||${line.qty}||${line.rate || 0}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        slNo: groups.size + 1,
        itemCode: line.itemCode,
        shades: [],
        qtyPerShade: line.qty,
        rate: line.rate || 0,
        subTotalQty: 0,
      };
      groups.set(key, group);
    }
    group.shades.push(line.colour);
    group.subTotalQty = round2_(group.subTotalQty + line.qty);
    totalShades += 1;
    grandQty = round2_(grandQty + line.qty);
  }
  return {
    orderId: order.orderId,
    clientOrderId: order.clientOrderId,
    partyName: order.partyName,
    date: order.date || fmtDate_(new Date(), "dd-MMM-yyyy"),
    groups: [...groups.values()],
    totalShades,
    grandQty,
  };
}

export function buildOrderTracker_(
  queryInput: string,
  orderRows: readonly SheetRow[],
  allottedRows: readonly SheetRow[],
  shippedRows: readonly SheetRow[],
  discardedRows: readonly SheetRow[],
  dispatchRows: readonly SheetRow[],
  immutableRows: readonly SheetRow[],
  maskRates: boolean,
): { status: "SUCCESS"; message: string; orders: TrackedOrderResult[] }
  | { status: "ERROR"; message: string; orders: [] } {
  const query = String(queryInput ?? "").trim();
  if (!query) {
    return { status: "ERROR", message: "Please enter an Order # (e.g. 2134) or Party Name to track.", orders: [] };
  }
  const queryUpper = query.toUpperCase().replace(/^#/, "");
  const exactNumericOrder = /^\d+$/.test(queryUpper);
  const slipMap = new Map<string, TrackerSlipMapValue[]>();
  for (let index = 1; index < dispatchRows.length; index += 1) {
    const row = dispatchRows[index];
    const slipNo = String(row[1] ?? "").trim();
    const invoice = String(row[7] ?? "").trim();
    for (const rawOrderId of String(row[4] ?? "").split(",")) {
      const orderId = rawOrderId.trim();
      if (!orderId) continue;
      const slips = slipMap.get(orderId) ?? [];
      slips.push({ slipNo, erpInvoice: invoice, date: fmtDate_(row[0], "dd-MMM-yyyy") });
      slipMap.set(orderId, slips);
    }
  }

  const orders = new Map<string, TrackerOrderBucket>();
  const ensureOrder = (orderId: string, clientOrderId: string, partyName: string, rawDate: unknown) => {
    let order = orders.get(orderId);
    if (!order) {
      order = {
        orderId,
        clientOrderId: clientOrderId || "",
        partyName: partyName || "",
        date: rawDate ? fmtDate_(rawDate, "dd-MMM-yyyy") : "",
        slips: (slipMap.get(orderId) ?? []).map((slip) => ({ ...slip })),
        openMtrs: 0,
        allottedMtrs: 0,
        shippedMtrs: 0,
        discardedMtrs: 0,
        lines: [],
        immutableLines: [],
      };
      orders.set(orderId, order);
    } else {
      if (!order.clientOrderId && clientOrderId) order.clientOrderId = clientOrderId;
      if (!order.partyName && partyName) order.partyName = partyName;
      if (!order.date && rawDate) order.date = fmtDate_(rawDate, "dd-MMM-yyyy");
    }
    return order;
  };
  const matches = (orderId: string, partyName: string, clientOrderId: string): boolean => {
    if (!orderId) return false;
    if (exactNumericOrder) {
      return orderId.toUpperCase() === queryUpper || clientOrderId.toUpperCase() === queryUpper;
    }
    return orderId.toUpperCase() === queryUpper
      || partyName.toUpperCase().includes(queryUpper)
      || clientOrderId.toUpperCase().includes(queryUpper);
  };

  const sources: ReadonlyArray<{ rows: readonly SheetRow[]; stage: "OPEN" | "ALLOTTED" | "SHIPPED" | "DISCARDED" }> = [
    { rows: orderRows, stage: "OPEN" },
    { rows: allottedRows, stage: "ALLOTTED" },
    { rows: shippedRows, stage: "SHIPPED" },
    { rows: discardedRows, stage: "DISCARDED" },
  ];
  for (const source of sources) {
    for (let index = source.rows.length - 1; index >= 1; index -= 1) {
      const row = source.rows[index];
      const orderId = String(row[0] ?? "").trim();
      const itemCode = String(row[2] ?? "").trim();
      if (!orderId || !itemCode) continue;
      const clientOrderId = String(row[1] ?? "").trim();
      const partyName = String(row[8] ?? "").trim();
      if (!matches(orderId, partyName, clientOrderId)) continue;
      if (orders.size >= 25 && !orders.has(orderId)) continue;
      const order = ensureOrder(orderId, clientOrderId, partyName, row[10]);
      const colour = normalizeColourCode_(row[3]);
      const orderQty = round2_(num_(row[4]));
      const actualMtrs = round2_(num_(row[7]));
      const barcode = String(row[9] ?? "").trim();
      const stage = source.stage === "OPEN"
        ? barcode.toUpperCase() === "D"
          ? "DISCARD_PENDING"
          : barcode && actualMtrs > 0
            ? "STAGED_CUT"
            : "OPEN"
        : source.stage;
      const rateIndex = source.stage === "OPEN" ? 11 : source.stage === "DISCARDED" ? 13 : 12;
      const rate = maskRates ? null : round2_(num_(row[rateIndex]));
      const invoice = source.stage === "SHIPPED" ? String(row[13] ?? "").trim() : "";
      if (stage === "OPEN" || stage === "STAGED_CUT") {
        order.openMtrs = round2_(order.openMtrs + orderQty);
      } else if (stage === "ALLOTTED") {
        order.allottedMtrs = round2_(order.allottedMtrs + (actualMtrs || orderQty));
      } else if (stage === "SHIPPED") {
        order.shippedMtrs = round2_(order.shippedMtrs + (actualMtrs || orderQty));
      } else {
        order.discardedMtrs = round2_(order.discardedMtrs + orderQty);
      }
      order.lines.push({
        stage,
        itemCode,
        colour,
        orderQty,
        actualMtrs,
        lotNo: String(row[5] ?? "").trim(),
        takaNo: String(row[6] ?? "").trim(),
        barcode,
        rate,
        erpInvoice: invoice && invoice !== "-" ? invoice : "",
        date: fmtDate_(row[10], "dd-MMM-yyyy"),
      });
    }
  }

  for (let index = 1; index < immutableRows.length; index += 1) {
    const row = immutableRows[index];
    const orderId = String(row[0] ?? "").trim();
    const itemCode = String(row[2] ?? "").trim();
    if (!orderId || !itemCode) continue;
    const partyName = String(row[8] ?? "").trim();
    const clientOrderId = String(row[1] ?? "").trim();
    if (!orders.has(orderId) && !matches(orderId, partyName, clientOrderId)) continue;
    if (orders.size >= 25 && !orders.has(orderId)) continue;
    const order = ensureOrder(orderId, clientOrderId, partyName, row[10]);
    const savedPdf = String(row[12] ?? "").trim();
    if (savedPdf && /^https?:\/\//i.test(savedPdf) && !order.pdfUrl) order.pdfUrl = savedPdf;
    order.immutableLines.push({
      itemCode,
      colour: normalizeColourCode_(row[3]),
      qty: round2_(num_(row[4])),
      rate: maskRates ? 0 : round2_(num_(row[11])),
    });
  }

  const results = [...orders.values()]
    .sort((left, right) => (Number.parseInt(right.orderId, 10) || 0) - (Number.parseInt(left.orderId, 10) || 0))
    .map((order): TrackedOrderResult => {
      const basis = order.immutableLines.length
        ? order.immutableLines
        : order.lines.map((line) => ({
          itemCode: line.itemCode,
          colour: line.colour,
          qty: line.orderQty || line.actualMtrs,
          rate: line.rate ?? 0,
        }));
      return {
        orderId: order.orderId,
        clientOrderId: order.clientOrderId,
        partyName: order.partyName,
        date: order.date,
        slips: order.slips,
        openMtrs: order.openMtrs,
        allottedMtrs: order.allottedMtrs,
        shippedMtrs: order.shippedMtrs,
        discardedMtrs: order.discardedMtrs,
        lines: order.lines,
        ...(order.pdfUrl ? { pdfUrl: order.pdfUrl } : {}),
        saleOrderDoc: createSaleOrderDoc_(order, basis),
      };
    });

  return results.length
    ? { status: "SUCCESS", message: `Found ${results.length} order(s) matching '${query}'.`, orders: results }
    : {
      status: "ERROR",
      message: `No orders found matching '${query}' across Open, Allotted, Shipped, or Discarded ledgers.`,
      orders: [],
    };
}

export interface PickSlipPlan {
  duplicates: DuplicatePickInfo[];
  slips: PickSlip[];
  logRows: unknown[][];
}

export function buildPickSlipPlan_(
  orderIdsInput: readonly string[],
  allowReprint: boolean,
  orderRows: readonly SheetRow[],
  pickLogRows: readonly SheetRow[],
  inventoryRows: readonly SheetRow[],
  partyPackMap: Readonly<Record<string, string>>,
  printedAt: string,
): PickSlipPlan {
  const orderIds = [...new Set(orderIdsInput.map((id) => String(id).trim()).filter(Boolean))];
  const printCounts = new Map<string, number>();
  for (let index = 1; index < pickLogRows.length; index += 1) {
    const base = String(pickLogRows[index][1] ?? "").trim().split("/")[0];
    if (base) printCounts.set(base, (printCounts.get(base) ?? 0) + 1);
  }
  const duplicates = orderIds.flatMap((orderId) => {
    const count = printCounts.get(orderId) ?? 0;
    return count ? [{ orderId, count }] : [];
  });
  if (duplicates.length && !allowReprint) return { duplicates, slips: [], logRows: [] };

  const fifoIndex = new Map<string, Array<{ lotNo: string; takaNo: string; stock: number }>>();
  for (let index = 1; index < inventoryRows.length; index += 1) {
    const row = inventoryRows[index];
    const stock = round2_(num_(row[3]));
    if (stock <= 0) continue;
    const key = `${String(row[1] ?? "").trim().toUpperCase()}||${normalizeColourCode_(row[2])}`;
    const rolls = fifoIndex.get(key) ?? [];
    rolls.push({
      lotNo: String(row[4] ?? "").trim(),
      takaNo: String(row[5] ?? "").trim(),
      stock,
    });
    fifoIndex.set(key, rolls);
  }

  const selectedIds = new Set(orderIds);
  const grouped = new Map<string, PickSlip>();
  for (let index = 1; index < orderRows.length; index += 1) {
    const row = orderRows[index];
    const orderId = String(row[0] ?? "").trim();
    const stagedBarcode = String(row[9] ?? "").trim();
    if (!selectedIds.has(orderId) || stagedBarcode.toUpperCase() === "D") continue;
    let order = grouped.get(orderId);
    if (!order) {
      const partyName = String(row[8] ?? "").trim();
      order = {
        orderId,
        clientOrderId: String(row[1] ?? "").trim(),
        partyName,
        packType: partyPackMap[partyName.toUpperCase()] || "Lump",
        orderDate: String(fmtDate_(row[10], "dd-MMM-yyyy")).replace(/^0/, ""),
        lines: [],
        totalTargetQty: 0,
        totalAvailableMatch: 0,
        displayOrderNo: "",
        printedAt,
        statusLabel: "Partial Stock",
      };
      grouped.set(orderId, order);
    }

    const itemCode = String(row[2] ?? "").trim();
    const colour = normalizeColourCode_(row[3]);
    const qty = round2_(num_(row[4]));
    const candidates = (fifoIndex.get(`${itemCode.toUpperCase()}||${colour}`) ?? []).slice(0, 3);
    const available = round2_(candidates.reduce((sum, roll) => sum + roll.stock, 0));
    order.lines.push({
      itemCode,
      colour,
      qty,
      stagedBarcode,
      suggestedRolls: candidates
        .map((roll) => `${roll.lotNo}/${roll.takaNo} (${roll.stock}m)`)
        .join(", ") || "SHORTAGE — No Roll in Stock",
    });
    order.totalTargetQty = round2_(order.totalTargetQty + qty);
    order.totalAvailableMatch = round2_(order.totalAvailableMatch + Math.min(qty, available));
  }

  const slips = [...grouped.values()];
  const logRows: unknown[][] = [];
  for (const slip of slips) {
    const nextVersion = (printCounts.get(slip.orderId) ?? 0) + 1;
    slip.displayOrderNo = nextVersion > 1 ? `${slip.orderId}/${nextVersion}` : slip.orderId;
    slip.statusLabel = slip.totalAvailableMatch >= slip.totalTargetQty ? "Fully Allocated" : "Partial Stock";
    logRows.push([
      printedAt,
      slip.displayOrderNo,
      slip.partyName,
      slip.lines.length,
      slip.totalTargetQty,
      slip.totalAvailableMatch,
      slip.statusLabel,
    ]);
  }
  return { duplicates, slips, logRows };
}

export interface ReconciliationPlan {
  dispatchUpdates: Array<{ range: string; values: unknown[][] }>;
  shippedInvoiceColumn: unknown[][] | null;
  stampedSlips: number;
  stampedShipRows: number;
}

export function buildReconciliationPlan_(
  updates: readonly ReconcileInvoiceItem[],
  dispatchRows: readonly SheetRow[],
  shippedRows: readonly SheetRow[],
): ReconciliationPlan {
  const dispatchUpdates: Array<{ range: string; values: unknown[][] }> = [];
  const modifiedShipRows = shippedRows.map((row) => [...row]);
  let stampedSlips = 0;
  let stampedShipRows = 0;
  for (const update of updates) {
    const slipNo = String(update.slipNo ?? "").trim();
    const invoiceNo = String(update.erpInvoiceNo ?? "").trim();
    if (!slipNo || !invoiceNo) continue;
    let systemOrders = new Set<string>();
    let partyTarget = "";
    for (let index = 1; index < dispatchRows.length; index += 1) {
      const row = dispatchRows[index];
      if (String(row[1] ?? "").trim() !== slipNo) continue;
      dispatchUpdates.push({ range: `Dispatch_Slip_Log!H${index + 1}`, values: [[invoiceNo]] });
      partyTarget = String(row[6] ?? "").trim().toUpperCase();
      systemOrders = new Set(String(row[4] ?? "").split(",").map((id) => id.trim()).filter(Boolean));
      stampedSlips += 1;
      break;
    }
    if (systemOrders.size === 0) continue;
    for (let index = modifiedShipRows.length - 1; index >= 1; index -= 1) {
      const row = modifiedShipRows[index];
      const orderId = String(row[0] ?? "").trim();
      const party = String(row[8] ?? "").trim().toUpperCase();
      const currentInvoice = String(row[13] ?? "").trim();
      if (
        systemOrders.has(orderId)
        && (!partyTarget || party === partyTarget)
        && (!currentInvoice || currentInvoice === "-")
      ) {
        row[13] = invoiceNo;
        stampedShipRows += 1;
      }
    }
  }

  const shippedInvoiceColumn = stampedShipRows > 0 && modifiedShipRows.length > 1
    ? modifiedShipRows.slice(1).map((row) => [row[13] || "-"])
    : null;
  return { dispatchUpdates, shippedInvoiceColumn, stampedSlips, stampedShipRows };
}

export function buildSaleOrderPdfName_(orderId: string, partyName: string): string {
  const cleanParty = String(partyName || "ORDER")
    .replace(/[^A-Za-z0-9 _-]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const cleanOrderId = String(orderId || "").replace(/[^A-Za-z0-9/_-]/g, "");
  return `Sale_Order_${cleanOrderId}_${cleanParty}${/test/i.test(cleanParty) ? ".pdf" : " TEST.pdf"}`;
}

function escHtml_(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderSaleOrderPdfHtml_(doc: SaleOrderDoc): string {
  let rowsHtml = "";
  for (const group of doc.groups) {
    rowsHtml += `<tr><td style="padding:5px 6px;text-align:center;">${group.slNo}</td><td colspan="4" style="padding:5px 6px;font-weight:bold;">${escHtml_(group.itemCode)}</td></tr>`;
    for (const shade of group.shades) {
      rowsHtml += `<tr><td></td><td></td><td style="padding:3px 6px;text-align:center;">${escHtml_(shade)}</td><td style="padding:3px 6px;text-align:center;">${group.qtyPerShade}</td><td style="padding:3px 6px;text-align:center;">${group.rate || "-"}</td></tr>`;
    }
    rowsHtml += `<tr style="font-weight:bold;"><td></td><td style="padding:5px 6px;text-align:center;">Sub-total</td><td></td><td style="padding:5px 6px;text-align:center;">${group.subTotalQty}</td><td style="padding:5px 6px;text-align:center;">${group.rate || "-"}</td></tr>`;
  }

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
body{font-family:Arial,Helvetica,sans-serif;color:#111;padding:28px 36px;font-size:12px}
.title{text-align:center;font-size:15px;font-weight:bold;margin-bottom:4px}
.comp{text-align:center;border-top:1.5px solid #111;border-bottom:1.5px solid #111;padding:6px 0;margin-bottom:14px}
.comp h2{margin:0 0 3px;font-size:18px;letter-spacing:.5px}
.comp div{font-size:11px;line-height:1.45}
table{width:100%;border-collapse:collapse}.meta td{padding:3px 4px;font-size:12px}
.items th{border-top:1.5px solid #111;border-bottom:1.5px solid #111;padding:6px;text-align:center;font-size:12px}
</style></head><body>
<div class="title">SALE ORDER</div>
<div class="comp"><h2>CIRCULAR TEXTILES</h2>
<div>X-11,12, LAXMINARAYAN IND. ESTATE, BRC COMPOUND, UDHANA, SURAT 394210 GUJARAT</div>
<div>Email: circulartexindia@gmail.com</div><div>GSTIN: 24DEKPS8560A1ZD</div></div>
<table class="meta" style="margin-bottom:14px"><tr><td><b>Date:</b> ${escHtml_(doc.date)}</td><td style="text-align:right"><b>Order No:</b> ${escHtml_(doc.orderId)}</td></tr>
<tr><td><b>Party:</b> ${escHtml_(doc.partyName)}</td><td style="text-align:right"><b>Customer Order ID:</b> ${escHtml_(doc.clientOrderId || "-")}</td></tr></table>
<table class="items"><thead><tr><th style="width:10%">Sl.No.</th><th style="width:38%">Item Code</th><th style="width:18%">Colour(s)</th><th style="width:17%">Qty (Mtrs)</th><th style="width:17%">Rate</th></tr></thead>
<tbody>${rowsHtml}<tr style="border-top:1px solid #999;font-weight:bold"><td></td><td style="padding:6px;text-align:center">Total</td>
<td style="padding:6px;text-align:center">${doc.totalShades}</td><td style="padding:6px;text-align:center">${doc.grandQty}</td><td></td></tr></tbody></table>
</body></html>`;
}
