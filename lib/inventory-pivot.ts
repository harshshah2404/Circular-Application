export type SheetRow = readonly unknown[];

export interface InventoryColourLevel {
  colour: string;
  stock: number;
  takas: number;
  barcodes: string[];
  lots: string[];
}

export interface InventoryItemLevel {
  itemCode: string;
  totalStock: number;
  totalTakas: number;
  colours: InventoryColourLevel[];
}

export interface InventoryOverview {
  grandStock: number;
  grandTakas: number;
  items: InventoryItemLevel[];
}

export interface PendingClientColourLevel {
  colour: string;
  qty: number;
  orderIds: string[];
  barcodes: string[];
}

export interface PendingClientItemLevel {
  itemCode: string;
  totalQty: number;
  colours: PendingClientColourLevel[];
}

export interface PendingClientPartyLevel {
  partyName: string;
  totalQty: number;
  items: PendingClientItemLevel[];
}

export interface PendingClientWise {
  grandQty: number;
  parties: PendingClientPartyLevel[];
}

export interface PendingQualityPartyLevel {
  partyName: string;
  qty: number;
  orderIds: string[];
  barcodes: string[];
}

export interface PendingQualityColourLevel {
  colour: string;
  totalQty: number;
  parties: PendingQualityPartyLevel[];
}

export interface PendingQualityItemLevel {
  itemCode: string;
  totalQty: number;
  colours: PendingQualityColourLevel[];
}

export interface PendingQualityWise {
  grandQty: number;
  items: PendingQualityItemLevel[];
}

export interface PendingOrderLine {
  orderId: string;
  clientOrderId: string;
  date: string;
  partyName: string;
  itemCode: string;
  colour: string;
  qty: number;
  lotNo: string;
  takaNo: string;
  actualMtrs: number;
  barcode: string;
  state: "STAGED" | "OPEN";
}

export interface InventoryPivotData {
  status: "SUCCESS";
  inventoryOverview: InventoryOverview;
  pendingClientWise: PendingClientWise;
  pendingQualityWise: PendingQualityWise;
  pendingOrderLines: PendingOrderLine[];
}

export interface PivotError {
  status: "ERROR";
  message: string;
}

export type InventoryPivotResult = InventoryPivotData | PivotError;

export interface TakaDetail {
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

export interface TakaDetailsData {
  status: "SUCCESS";
  itemCode: string;
  colour: string;
  totalTakas: number;
  totalStock: number;
  takas: TakaDetail[];
}

export type TakaDetailsResult = TakaDetailsData | PivotError;

interface InventoryColourBucket {
  colour: string;
  stock: number;
  takas: number;
  barcodes: string[];
  lotSet: Set<string>;
}

interface InventoryItemBucket {
  itemCode: string;
  totalStock: number;
  totalTakas: number;
  colours: Map<string, InventoryColourBucket>;
}

interface PendingColourBucket {
  colour: string;
  qty: number;
  orderSet: Set<string>;
  barcodeSet: Set<string>;
}

interface PendingItemBucket {
  itemCode: string;
  totalQty: number;
  colours: Map<string, PendingColourBucket>;
}

interface PendingPartyBucket {
  partyName: string;
  totalQty: number;
  items: Map<string, PendingItemBucket>;
}

interface QualityPartyBucket {
  partyName: string;
  qty: number;
  orderSet: Set<string>;
  barcodeSet: Set<string>;
}

interface QualityColourBucket {
  colour: string;
  totalQty: number;
  parties: Map<string, QualityPartyBucket>;
}

interface QualityItemBucket {
  itemCode: string;
  totalQty: number;
  colours: Map<string, QualityColourBucket>;
}

export function compareAlphaAsc(a: unknown, b: unknown): number {
  return String(a || "").localeCompare(String(b || ""), undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

export function compareShadeNatural(a: unknown, b: unknown): number {
  const shadeA = String(a || "").trim().toUpperCase();
  const shadeB = String(b || "").trim().toUpperCase();
  const matchA = shadeA.match(/^C?(\d+)(.*)$/);
  const matchB = shadeB.match(/^C?(\d+)(.*)$/);

  if (matchA && matchB) {
    const numberA = Number.parseInt(matchA[1], 10);
    const numberB = Number.parseInt(matchB[1], 10);
    if (numberA !== numberB) return numberA - numberB;
    return String(matchA[2] || "").localeCompare(String(matchB[2] || ""), undefined, {
      numeric: true,
      sensitivity: "base",
    });
  }
  if (matchA && !matchB) return -1;
  if (!matchA && matchB) return 1;
  return shadeA.localeCompare(shadeB, undefined, { numeric: true, sensitivity: "base" });
}

export function normalizeColourCode(rawColour: unknown): string {
  const colour = String(rawColour || "").trim().toUpperCase().replace(/\s+/g, "");
  if (!colour) return "";
  return colour.charAt(0) === "C" ? colour : `C${colour}`;
}

export function num(value: unknown): number {
  if (typeof value === "number") return Number.isNaN(value) ? 0 : value;
  if (value === null || value === undefined) return 0;
  const cleaned = String(value).replace(/[₹,\s]/g, "").trim();
  const parsed = Number.parseFloat(cleaned);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function round2(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function parseAnyDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (!value) return null;

  const source = String(value).trim();
  if (!source) return null;

  const iso = source.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), 12);
  }

  const numericDate = source.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (numericDate) {
    let year = Number(numericDate[3]);
    if (year < 100) year += 2000;
    return new Date(year, Number(numericDate[2]) - 1, Number(numericDate[1]), 12);
  }

  const months: Readonly<Record<string, number>> = {
    jan: 0,
    feb: 1,
    mar: 2,
    apr: 3,
    may: 4,
    jun: 5,
    jul: 6,
    aug: 7,
    sep: 8,
    oct: 9,
    nov: 10,
    dec: 11,
  };
  const monthDate = source.match(/^(\d{1,2})[\-\s]([A-Za-z]{3})[\-\s](\d{2,4})/);
  if (monthDate && months[monthDate[2].toLowerCase()] !== undefined) {
    let year = Number(monthDate[3]);
    if (year < 100) year += 2000;
    return new Date(year, months[monthDate[2].toLowerCase()], Number(monthDate[1]), 12);
  }

  const parsed = new Date(source);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function fmtDate(value: unknown, pattern = "dd-MMM-yyyy"): string {
  const date = parseAnyDate(value) ?? new Date();
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const fields = new Map(parts.map((part) => [part.type, part.value]));
  const hour24 = Number(fields.get("hour") || "0");
  const tokens: Readonly<Record<string, string>> = {
    dd: fields.get("day") || "",
    MMM: fields.get("month") || "",
    yyyy: fields.get("year") || "",
    HH: String(hour24).padStart(2, "0"),
    hh: String(hour24 % 12 || 12).padStart(2, "0"),
    mm: fields.get("minute") || "",
    ss: fields.get("second") || "",
    a: hour24 < 12 ? "AM" : "PM",
  };

  return pattern.replace(/yyyy|MMM|dd|HH|hh|mm|ss|a/g, (token) => tokens[token] || "");
}

function cell(row: SheetRow, index: number): unknown {
  return row[index];
}

function rowsWithoutHeader(rows: readonly SheetRow[]): readonly SheetRow[] {
  return rows.length > 0 ? rows.slice(1) : [];
}

function getOrCreate<K, V>(map: Map<K, V>, key: K, create: () => V): V {
  const found = map.get(key);
  if (found) return found;
  const value = create();
  map.set(key, value);
  return value;
}

export function buildInventoryPivot(
  inventoryRows: readonly SheetRow[],
  orderRows: readonly SheetRow[],
): InventoryPivotData {
  const inventoryItems = new Map<string, InventoryItemBucket>();
  const clientParties = new Map<string, PendingPartyBucket>();
  const qualityItems = new Map<string, QualityItemBucket>();
  const pendingOrderLines: PendingOrderLine[] = [];
  let grandStock = 0;
  let grandTakas = 0;
  let grandPendingQty = 0;

  for (const row of rowsWithoutHeader(inventoryRows)) {
    const barcode = String(cell(row, 0) || "").trim().toUpperCase();
    const itemCode = String(cell(row, 1) || "").trim();
    const stock = round2(num(cell(row, 3)));
    if (!itemCode || stock <= 0) continue;

    const colour = normalizeColourCode(cell(row, 2) || "OTHER");
    const lot = String(cell(row, 4) || "").trim().toUpperCase();
    const item = getOrCreate(inventoryItems, itemCode, () => ({
      itemCode,
      totalStock: 0,
      totalTakas: 0,
      colours: new Map(),
    }));
    item.totalStock = round2(item.totalStock + stock);
    item.totalTakas += 1;
    grandStock = round2(grandStock + stock);
    grandTakas += 1;

    const shade = getOrCreate(item.colours, colour, () => ({
      colour,
      stock: 0,
      takas: 0,
      barcodes: [],
      lotSet: new Set(),
    }));
    shade.stock = round2(shade.stock + stock);
    shade.takas += 1;
    if (barcode) shade.barcodes.push(barcode);
    if (lot) shade.lotSet.add(lot);
  }

  for (const row of rowsWithoutHeader(orderRows)) {
    const orderId = String(cell(row, 0) || "").trim();
    const clientOrderId = String(cell(row, 1) || "").trim();
    const itemCode = String(cell(row, 2) || "").trim();
    const colour = normalizeColourCode(cell(row, 3) || "OTHER");
    const qty = round2(num(cell(row, 4)));
    const lotNo = String(cell(row, 5) || "").trim();
    const takaNo = String(cell(row, 6) || "").trim();
    const actualMtrs = round2(num(cell(row, 7)));
    const partyName = String(cell(row, 8) || "").trim();
    const rawBarcode = String(cell(row, 9) || "").trim();
    const normalizedBarcode = rawBarcode.toUpperCase();
    const date = fmtDate(cell(row, 10), "dd-MMM-yyyy");

    if (!itemCode || !partyName || qty <= 0 || normalizedBarcode === "D") continue;

    grandPendingQty = round2(grandPendingQty + qty);
    pendingOrderLines.push({
      orderId,
      clientOrderId,
      date,
      partyName,
      itemCode,
      colour,
      qty,
      lotNo,
      takaNo,
      actualMtrs,
      barcode: rawBarcode,
      state: rawBarcode && actualMtrs > 0 ? "STAGED" : "OPEN",
    });

    const party = getOrCreate(clientParties, partyName, () => ({
      partyName,
      totalQty: 0,
      items: new Map(),
    }));
    party.totalQty = round2(party.totalQty + qty);
    const partyItem = getOrCreate(party.items, itemCode, () => ({
      itemCode,
      totalQty: 0,
      colours: new Map(),
    }));
    partyItem.totalQty = round2(partyItem.totalQty + qty);
    const partyColour = getOrCreate(partyItem.colours, colour, () => ({
      colour,
      qty: 0,
      orderSet: new Set(),
      barcodeSet: new Set(),
    }));
    partyColour.qty = round2(partyColour.qty + qty);
    if (orderId) partyColour.orderSet.add(orderId);
    if (normalizedBarcode) partyColour.barcodeSet.add(normalizedBarcode);

    const qualityItem = getOrCreate(qualityItems, itemCode, () => ({
      itemCode,
      totalQty: 0,
      colours: new Map(),
    }));
    qualityItem.totalQty = round2(qualityItem.totalQty + qty);
    const qualityColour = getOrCreate(qualityItem.colours, colour, () => ({
      colour,
      totalQty: 0,
      parties: new Map(),
    }));
    qualityColour.totalQty = round2(qualityColour.totalQty + qty);
    const qualityParty = getOrCreate(qualityColour.parties, partyName, () => ({
      partyName,
      qty: 0,
      orderSet: new Set(),
      barcodeSet: new Set(),
    }));
    qualityParty.qty = round2(qualityParty.qty + qty);
    if (orderId) qualityParty.orderSet.add(orderId);
    if (normalizedBarcode) qualityParty.barcodeSet.add(normalizedBarcode);
  }

  const inventoryOverview: InventoryOverview = {
    grandStock,
    grandTakas,
    items: [...inventoryItems.values()]
      .sort((a, b) => compareAlphaAsc(a.itemCode, b.itemCode))
      .map((item) => ({
        itemCode: item.itemCode,
        totalStock: item.totalStock,
        totalTakas: item.totalTakas,
        colours: [...item.colours.values()]
          .sort((a, b) => compareShadeNatural(a.colour, b.colour))
          .map((colour) => ({
            colour: colour.colour,
            stock: colour.stock,
            takas: colour.takas,
            barcodes: colour.barcodes,
            lots: [...colour.lotSet],
          })),
      })),
  };

  const pendingClientWise: PendingClientWise = {
    grandQty: grandPendingQty,
    parties: [...clientParties.values()]
      .sort((a, b) => compareAlphaAsc(a.partyName, b.partyName))
      .map((party) => ({
        partyName: party.partyName,
        totalQty: party.totalQty,
        items: [...party.items.values()]
          .sort((a, b) => compareAlphaAsc(a.itemCode, b.itemCode))
          .map((item) => ({
            itemCode: item.itemCode,
            totalQty: item.totalQty,
            colours: [...item.colours.values()]
              .sort((a, b) => compareShadeNatural(a.colour, b.colour))
              .map((colour) => ({
                colour: colour.colour,
                qty: colour.qty,
                orderIds: [...colour.orderSet].sort(compareAlphaAsc),
                barcodes: [...colour.barcodeSet],
              })),
          })),
      })),
  };

  const pendingQualityWise: PendingQualityWise = {
    grandQty: grandPendingQty,
    items: [...qualityItems.values()]
      .sort((a, b) => compareAlphaAsc(a.itemCode, b.itemCode))
      .map((item) => ({
        itemCode: item.itemCode,
        totalQty: item.totalQty,
        colours: [...item.colours.values()]
          .sort((a, b) => compareShadeNatural(a.colour, b.colour))
          .map((colour) => ({
            colour: colour.colour,
            totalQty: colour.totalQty,
            parties: [...colour.parties.values()]
              .sort((a, b) => compareAlphaAsc(a.partyName, b.partyName))
              .map((party) => ({
                partyName: party.partyName,
                qty: party.qty,
                orderIds: [...party.orderSet].sort(compareAlphaAsc),
                barcodes: [...party.barcodeSet],
              })),
          })),
      })),
  };

  return {
    status: "SUCCESS",
    inventoryOverview,
    pendingClientWise,
    pendingQualityWise,
    pendingOrderLines,
  };
}

export function buildTakaDetails(
  inventoryRows: readonly SheetRow[],
  requestedItemCode: string,
  requestedColour = "",
): TakaDetailsResult {
  const targetItem = String(requestedItemCode || "").trim();
  const targetColour = String(requestedColour || "").trim();
  const normalizedColour = targetColour ? normalizeColourCode(targetColour) : "";

  if (!targetItem) {
    return { status: "ERROR", message: "Item Code is required to load Taka details." };
  }

  let totalStock = 0;
  const takas: TakaDetail[] = [];
  for (const row of rowsWithoutHeader(inventoryRows)) {
    const itemCode = String(cell(row, 1) || "").trim();
    const stock = round2(num(cell(row, 3)));
    if (stock <= 0 || itemCode.toUpperCase() !== targetItem.toUpperCase()) continue;

    const colour = normalizeColourCode(cell(row, 2) || "OTHER");
    if (normalizedColour && colour !== normalizedColour) continue;

    totalStock = round2(totalStock + stock);
    takas.push({
      barcode: String(cell(row, 0) || "").trim(),
      itemCode,
      colour,
      stock,
      lotNo: String(cell(row, 4) || "").trim(),
      takaNo: String(cell(row, 5) || "").trim(),
      mill: String(cell(row, 9) || "").trim(),
      billNo: String(cell(row, 10) || "").trim(),
      billDate: fmtDate(cell(row, 11), "dd-MMM-yyyy"),
    });
  }

  takas.sort((a, b) => {
    const colourComparison = compareShadeNatural(a.colour, b.colour);
    if (colourComparison !== 0) return colourComparison;
    const lotComparison = compareAlphaAsc(a.lotNo, b.lotNo);
    if (lotComparison !== 0) return lotComparison;
    return compareAlphaAsc(a.takaNo, b.takaNo);
  });

  return {
    status: "SUCCESS",
    itemCode: targetItem,
    colour: normalizedColour || "ALL SHADES",
    totalTakas: takas.length,
    totalStock,
    takas,
  };
}
