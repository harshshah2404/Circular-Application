"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getTakaDetails, refreshInventoryPivot } from "@/app/actions/inventory-pivot";
import ActionButton from "@/components/ui/action-button";
import Modal from "@/components/ui/modal";
import QrPhotoInput from "@/components/ui/qr-photo-input";
import SearchInput from "@/components/ui/search-input";
import {
  EmptyTableRow,
  ModuleHeader,
  PageFrame,
  StatusAlert,
  TabNav,
} from "@/components/ui/primitives";
import type {
  InventoryItemLevel,
  InventoryPivotData,
  InventoryPivotResult,
  PendingClientPartyLevel,
  PendingOrderLine,
  PendingQualityItemLevel,
  TakaDetailsResult,
} from "@/lib/inventory-pivot";

const focusTabs = [
  { id: "inventory", label: "1. Inventory Overview" },
  { id: "client", label: "2. Client-Wise Orders" },
  { id: "quality", label: "3. Quality-Wise Orders" },
] as const;

type ViewId = (typeof focusTabs)[number]["id"];
type DetailSelection =
  | { kind: "taka"; itemCode: string; colour: string }
  | { kind: "orders"; partyName: string; itemCode: string; colour: string }
  | null;

function hierarchyKey(...parts: string[]): string {
  return JSON.stringify(parts);
}

function quantity(value: number): string {
  return value.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

function containsSearch(search: string, ...values: string[]): boolean {
  if (!search) return true;
  const query = search.trim().toLocaleLowerCase();
  return values.some((value) => value.toLocaleLowerCase().includes(query));
}

function itemMatches(item: InventoryItemLevel, search: string): boolean {
  return containsSearch(search, item.itemCode) ||
    item.colours.some((colour) =>
      containsSearch(search, colour.colour, ...colour.barcodes, ...colour.lots),
    );
}

function partyMatches(party: PendingClientPartyLevel, search: string): boolean {
  return containsSearch(search, party.partyName) ||
    party.items.some((item) =>
      containsSearch(search, item.itemCode) ||
      item.colours.some((colour) =>
        containsSearch(search, colour.colour, ...colour.orderIds, ...colour.barcodes),
      ),
    );
}

function qualityItemMatches(item: PendingQualityItemLevel, search: string): boolean {
  return containsSearch(search, item.itemCode) ||
    item.colours.some((colour) =>
      containsSearch(search, colour.colour) ||
      colour.parties.some((party) =>
        containsSearch(search, party.partyName, ...party.orderIds, ...party.barcodes),
      ),
    );
}

function matchingOrderLines(
  data: InventoryPivotData,
  selection: Exclude<DetailSelection, null>,
): PendingOrderLine[] {
  if (selection.kind !== "orders") return [];
  return data.pendingOrderLines.filter((line) =>
    line.partyName === selection.partyName &&
    line.itemCode === selection.itemCode &&
    line.colour === selection.colour,
  );
}

export default function PivotDashboard({ data }: { data: InventoryPivotResult }) {
  const router = useRouter();
  const [view, setView] = useState<ViewId>("inventory");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [selection, setSelection] = useState<DetailSelection>(null);
  const [takaResult, setTakaResult] = useState<TakaDetailsResult | null>(null);
  const [takaSearch, setTakaSearch] = useState("");
  const [takaLoading, setTakaLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [actionError, setActionError] = useState("");
  const takaRequestId = useRef(0);

  const hierarchyKeys = useMemo(() => {
    if (data.status !== "SUCCESS") return [];
    return [
      ...data.inventoryOverview.items.flatMap((item) => [
        hierarchyKey("inventory", item.itemCode),
      ]),
      ...data.pendingClientWise.parties.flatMap((party) => [
        hierarchyKey("client-party", party.partyName),
        ...party.items.map((item) => hierarchyKey("client-item", party.partyName, item.itemCode)),
      ]),
      ...data.pendingQualityWise.items.flatMap((item) => [
        hierarchyKey("quality-item", item.itemCode),
        ...item.colours.map((colour) => hierarchyKey("quality-colour", item.itemCode, colour.colour)),
      ]),
    ];
  }, [data]);

  const toggleExpanded = useCallback((key: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  async function openTakaDetails(itemCode: string, colour: string) {
    const requestId = ++takaRequestId.current;
    setSelection({ kind: "taka", itemCode, colour });
    setTakaResult(null);
    setTakaSearch("");
    setTakaLoading(true);

    try {
      const result = await getTakaDetails(itemCode, colour);
      if (requestId === takaRequestId.current) setTakaResult(result);
    } catch (error) {
      console.error("Could not request Taka details.", error);
      if (requestId === takaRequestId.current) {
        setTakaResult({
          status: "ERROR",
          message: "Taka details could not be loaded. Please try again.",
        });
      }
    } finally {
      if (requestId === takaRequestId.current) setTakaLoading(false);
    }
  }

  async function refresh() {
    setRefreshing(true);
    setActionError("");
    try {
      const result = await refreshInventoryPivot();
      if (result.status === "ERROR") {
        setActionError(result.message);
        return;
      }
      router.refresh();
    } catch (error) {
      console.error("Could not refresh inventory dashboard.", error);
      setActionError("The inventory refresh could not be completed. Please try again.");
    } finally {
      setRefreshing(false);
    }
  }

  function chooseView(id: string) {
    if (id === "inventory" || id === "client" || id === "quality") setView(id);
  }

  const isExpanded = (key: string) => expanded.has(key);
  const inventoryItems = data.status === "SUCCESS" ? data.inventoryOverview.items : [];
  const clientParties = data.status === "SUCCESS" ? data.pendingClientWise.parties : [];
  const qualityItems = data.status === "SUCCESS" ? data.pendingQualityWise.items : [];
  const orderLines = data.status === "SUCCESS" && selection
    ? matchingOrderLines(data, selection)
    : [];
  const visibleTakas = takaResult?.status === "SUCCESS"
    ? takaResult.takas.filter((taka) =>
      containsSearch(takaSearch, taka.barcode, taka.lotNo, taka.takaNo, taka.mill),
    )
    : [];
  const visibleTakaStock = visibleTakas.reduce((total, taka) => total + taka.stock, 0);
  const closeDetails = useCallback(() => {
    takaRequestId.current += 1;
    setSelection(null);
    setTakaSearch("");
    setTakaLoading(false);
  }, []);

  return (
    <PageFrame className="inventory-dashboard">
      <ModuleHeader
        title="Inventory Dashboard / Pivots"
        subtitle="Inventory and pending-order pivots from Google Sheets, with Taka and order-line drill-down."
        actions={
          <ActionButton
            className="button-small"
            disabled={refreshing}
            icon="↻"
            loading={refreshing}
            onClick={refresh}
            tone="secondary"
            type="button"
          >
            Refresh
          </ActionButton>
        }
      />
      {actionError ? <StatusAlert tone="error">{actionError}</StatusAlert> : null}
      {data.status === "ERROR" ? (
        <StatusAlert tone="error" title="Inventory data unavailable">{data.message}</StatusAlert>
      ) : null}
      <div className="section-card">
        <div className="field-grid align-end">
          <SearchInput
            label="Search inventory and orders"
            onChange={setSearch}
            placeholder="Quality, shade, party, order, lot, or barcode"
            span={8}
            value={search}
          />
          <div className="field field-span-4">
            <span className="field-label">Search by roll QR</span>
            <QrPhotoInput
              label="inventory pivots"
              maxNumberOfSymbols={4}
              mode="first"
              onCodes={(codes) => setSearch(codes[0] ?? "")}
            />
          </div>
          <div className="field field-span-4">
            <span className="field-label">Pivot controls</span>
            <div className="button-row-compact">
              <button
                className="button button-secondary button-small"
                disabled={!hierarchyKeys.length}
                onClick={() => setExpanded(new Set(hierarchyKeys))}
                type="button"
              >
                ⊞ Expand all
              </button>
              <button
                className="button button-secondary button-small"
                disabled={!hierarchyKeys.length}
                onClick={() => setExpanded(new Set())}
                type="button"
              >
                ⊟ Collapse all
              </button>
            </div>
          </div>
        </div>
      </div>
      <TabNav items={focusTabs} activeId={view} label="Inventory pivot views" onChange={chooseView} />

      {view === "inventory" ? (
        <section className="section-card section-gap-top">
          <h2 className="section-label">Inventory Overview</h2>
          <p className="muted">Item Code (A–Z) → Colour (natural shade order) · Searchable by barcode and lot</p>
          <div className="table-wrap">
            <table className="data-table">
              <caption>Inventory by item code and colour</caption>
              <thead>
                <tr>
                  <th scope="col">Item Code / Colour</th>
                  <th className="text-right" scope="col">Total Stock</th>
                  <th className="text-right" scope="col">Takas</th>
                </tr>
              </thead>
              <tbody>
                {inventoryItems.filter((item) => itemMatches(item, search)).flatMap((item) => {
                  const key = hierarchyKey("inventory", item.itemCode);
                  const rows = [
                    <tr key={key}>
                      <th scope="row">
                        <button
                          aria-expanded={isExpanded(key)}
                          className="pivot-toggle"
                          onClick={() => toggleExpanded(key)}
                          type="button"
                        >
                          <span aria-hidden="true">{isExpanded(key) ? "▾" : "▸"}</span>
                          {item.itemCode}
                        </button>
                      </th>
                      <td className="text-right">{quantity(item.totalStock)}</td>
                      <td className="text-right">{quantity(item.totalTakas)}</td>
                    </tr>,
                  ];

                  if (isExpanded(key)) {
                    for (const colour of item.colours.filter((shade) =>
                      containsSearch(search, item.itemCode) ||
                      containsSearch(search, shade.colour, ...shade.barcodes, ...shade.lots),
                    )) {
                      rows.push(
                        <tr key={`${key}:${colour.colour}`}>
                          <td className="pivot-indent-1">
                            <button
                              className="pivot-link"
                              onClick={() => void openTakaDetails(item.itemCode, colour.colour)}
                              type="button"
                            >
                              {colour.colour}
                            </button>
                          </td>
                          <td className="text-right">
                            <button
                              className="pivot-link"
                              onClick={() => void openTakaDetails(item.itemCode, colour.colour)}
                              type="button"
                            >
                              {quantity(colour.stock)}
                            </button>
                          </td>
                          <td className="text-right">
                            <button
                              className="pivot-link"
                              onClick={() => void openTakaDetails(item.itemCode, colour.colour)}
                              type="button"
                            >
                              {quantity(colour.takas)}
                            </button>
                          </td>
                        </tr>,
                      );
                    }
                  }
                  return rows;
                })}
                {data.status !== "SUCCESS" || inventoryItems.length === 0 ? (
                  <EmptyTableRow columns={3}>
                    {data.status === "ERROR" ? "No inventory rows are available." : "No inventory records were found."}
                  </EmptyTableRow>
                ) : null}
                {data.status === "SUCCESS" && inventoryItems.length > 0 &&
                  inventoryItems.filter((item) => itemMatches(item, search)).length === 0 ? (
                    <EmptyTableRow columns={3}>No inventory rows match “{search}”.</EmptyTableRow>
                  ) : null}
              </tbody>
              {data.status === "SUCCESS" ? (
                <tfoot>
                  <tr>
                    <th scope="row">Total</th>
                    <td className="text-right">{quantity(data.inventoryOverview.grandStock)}</td>
                    <td className="text-right">{quantity(data.inventoryOverview.grandTakas)}</td>
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
        </section>
      ) : view === "client" ? (
        <section className="section-card section-gap-top">
          <h2 className="section-label">Pending Orders Client-Wise</h2>
          <p className="muted">Party (A–Z) → Item Code (A–Z) → Colour · Select a quantity to inspect its order lines</p>
          <div className="table-wrap">
            <table className="data-table">
              <caption>Pending order quantities by client</caption>
              <thead>
                <tr>
                  <th scope="col">Party / Item / Colour</th>
                  <th className="text-right" scope="col">Pending Quantity</th>
                </tr>
              </thead>
              <tbody>
                {clientParties.filter((party) => partyMatches(party, search)).flatMap((party) => {
                  const partyKey = hierarchyKey("client-party", party.partyName);
                  const rows = [
                    <tr key={partyKey}>
                      <th scope="row">
                        <button
                          aria-expanded={isExpanded(partyKey)}
                          className="pivot-toggle"
                          onClick={() => toggleExpanded(partyKey)}
                          type="button"
                        >
                          <span aria-hidden="true">{isExpanded(partyKey) ? "▾" : "▸"}</span>
                          {party.partyName}
                        </button>
                      </th>
                      <td className="text-right">{quantity(party.totalQty)}</td>
                    </tr>,
                  ];

                  if (isExpanded(partyKey)) {
                    for (const item of party.items.filter((entry) =>
                      containsSearch(search, party.partyName, entry.itemCode) ||
                      entry.colours.some((colour) =>
                        containsSearch(search, colour.colour, ...colour.orderIds, ...colour.barcodes),
                      ),
                    )) {
                      const itemKey = hierarchyKey("client-item", party.partyName, item.itemCode);
                      rows.push(
                        <tr key={itemKey}>
                          <td className="pivot-indent-1">
                            <button
                              aria-expanded={isExpanded(itemKey)}
                              className="pivot-toggle"
                              onClick={() => toggleExpanded(itemKey)}
                              type="button"
                            >
                              <span aria-hidden="true">{isExpanded(itemKey) ? "▾" : "▸"}</span>
                              {item.itemCode}
                            </button>
                          </td>
                          <td className="text-right">{quantity(item.totalQty)}</td>
                        </tr>,
                      );
                      if (isExpanded(itemKey)) {
                        for (const colour of item.colours.filter((shade) =>
                          containsSearch(search, party.partyName, item.itemCode) ||
                          containsSearch(search, shade.colour, ...shade.orderIds, ...shade.barcodes),
                        )) {
                          rows.push(
                            <tr key={`${itemKey}:${colour.colour}`}>
                              <td className="pivot-indent-2">{colour.colour}</td>
                              <td className="text-right">
                                <button
                                  className="pivot-link"
                                  onClick={() => setSelection({
                                    kind: "orders",
                                    partyName: party.partyName,
                                    itemCode: item.itemCode,
                                    colour: colour.colour,
                                  })}
                                  type="button"
                                >
                                  {quantity(colour.qty)}
                                </button>
                              </td>
                            </tr>,
                          );
                        }
                      }
                    }
                  }
                  return rows;
                })}
                {data.status !== "SUCCESS" || clientParties.length === 0 ? (
                  <EmptyTableRow columns={2}>
                    {data.status === "ERROR" ? "Pending order rows are unavailable." : "No pending order lines were found."}
                  </EmptyTableRow>
                ) : null}
                {data.status === "SUCCESS" && clientParties.length > 0 &&
                  clientParties.filter((party) => partyMatches(party, search)).length === 0 ? (
                    <EmptyTableRow columns={2}>No pending orders match “{search}”.</EmptyTableRow>
                  ) : null}
              </tbody>
              {data.status === "SUCCESS" ? (
                <tfoot><tr><th scope="row">Total</th><td className="text-right">{quantity(data.pendingClientWise.grandQty)}</td></tr></tfoot>
              ) : null}
            </table>
          </div>
        </section>
      ) : (
        <section className="section-card section-gap-top">
          <h2 className="section-label">Pending Orders Quality-Wise</h2>
          <p className="muted">Item Code (A–Z) → Colour → Party (A–Z) · Select a quantity to inspect its order lines</p>
          <div className="table-wrap">
            <table className="data-table">
              <caption>Pending order quantities by item and colour</caption>
              <thead>
                <tr>
                  <th scope="col">Item / Colour / Party</th>
                  <th className="text-right" scope="col">Pending Quantity</th>
                </tr>
              </thead>
              <tbody>
                {qualityItems.filter((item) => qualityItemMatches(item, search)).flatMap((item) => {
                  const itemKey = hierarchyKey("quality-item", item.itemCode);
                  const rows = [
                    <tr key={itemKey}>
                      <th scope="row">
                        <button
                          aria-expanded={isExpanded(itemKey)}
                          className="pivot-toggle"
                          onClick={() => toggleExpanded(itemKey)}
                          type="button"
                        >
                          <span aria-hidden="true">{isExpanded(itemKey) ? "▾" : "▸"}</span>
                          {item.itemCode}
                        </button>
                      </th>
                      <td className="text-right">{quantity(item.totalQty)}</td>
                    </tr>,
                  ];

                  if (isExpanded(itemKey)) {
                    for (const colour of item.colours.filter((shade) =>
                      containsSearch(search, item.itemCode, shade.colour) ||
                      shade.parties.some((party) =>
                        containsSearch(search, party.partyName, ...party.orderIds, ...party.barcodes),
                      ),
                    )) {
                      const colourKey = hierarchyKey("quality-colour", item.itemCode, colour.colour);
                      rows.push(
                        <tr key={colourKey}>
                          <td className="pivot-indent-1">
                            <button
                              aria-expanded={isExpanded(colourKey)}
                              className="pivot-toggle"
                              onClick={() => toggleExpanded(colourKey)}
                              type="button"
                            >
                              <span aria-hidden="true">{isExpanded(colourKey) ? "▾" : "▸"}</span>
                              {colour.colour}
                            </button>
                          </td>
                          <td className="text-right">{quantity(colour.totalQty)}</td>
                        </tr>,
                      );
                      if (isExpanded(colourKey)) {
                        for (const party of colour.parties.filter((entry) =>
                          containsSearch(search, item.itemCode, colour.colour, entry.partyName, ...entry.orderIds, ...entry.barcodes),
                        )) {
                          rows.push(
                            <tr key={`${colourKey}:${party.partyName}`}>
                              <td className="pivot-indent-2">{party.partyName}</td>
                              <td className="text-right">
                                <button
                                  className="pivot-link"
                                  onClick={() => setSelection({
                                    kind: "orders",
                                    partyName: party.partyName,
                                    itemCode: item.itemCode,
                                    colour: colour.colour,
                                  })}
                                  type="button"
                                >
                                  {quantity(party.qty)}
                                </button>
                              </td>
                            </tr>,
                          );
                        }
                      }
                    }
                  }
                  return rows;
                })}
                {data.status !== "SUCCESS" || qualityItems.length === 0 ? (
                  <EmptyTableRow columns={2}>
                    {data.status === "ERROR" ? "Pending order rows are unavailable." : "No pending order lines were found."}
                  </EmptyTableRow>
                ) : null}
                {data.status === "SUCCESS" && qualityItems.length > 0 &&
                  qualityItems.filter((item) => qualityItemMatches(item, search)).length === 0 ? (
                    <EmptyTableRow columns={2}>No pending orders match “{search}”.</EmptyTableRow>
                  ) : null}
              </tbody>
              {data.status === "SUCCESS" ? (
                <tfoot><tr><th scope="row">Total</th><td className="text-right">{quantity(data.pendingQualityWise.grandQty)}</td></tr></tfoot>
              ) : null}
            </table>
          </div>
        </section>
      )}

      <Modal
        onClose={closeDetails}
        open={selection !== null}
        title={selection?.kind === "taka"
          ? `Taka Details · ${selection.itemCode} · ${selection.colour}`
          : "Pending Order Lines"}
      >
        {selection?.kind === "taka" ? (
          takaLoading ? (
            <p aria-live="polite" className="muted">Loading Taka details…</p>
          ) : takaResult?.status === "ERROR" ? (
            <StatusAlert tone="error">{takaResult.message}</StatusAlert>
          ) : takaResult?.status === "SUCCESS" ? (
            <>
              <p className="muted">
                {visibleTakas.length} of {takaResult.totalTakas} Takas · {quantity(visibleTakaStock)} matching stock
              </p>
              <div className="qr-scan-field-tools">
                <SearchInput
                  label="Filter by lot, Taka, barcode, or mill"
                  onChange={setTakaSearch}
                  placeholder="Filter Taka details"
                  span={12}
                  value={takaSearch}
                />
                <QrPhotoInput
                  label="Taka details"
                  maxNumberOfSymbols={4}
                  mode="first"
                  onCodes={(codes) => setTakaSearch(codes[0] ?? "")}
                />
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <caption>{takaResult.itemCode} · {takaResult.colour}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Colour</th>
                      <th scope="col">Barcode</th>
                      <th scope="col">Lot</th>
                      <th scope="col">Taka</th>
                      <th className="text-right" scope="col">Stock</th>
                      <th scope="col">Mill</th>
                      <th scope="col">Bill No.</th>
                      <th scope="col">Bill Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleTakas.length ? visibleTakas.map((taka, index) => (
                      <tr key={`${taka.barcode}:${taka.lotNo}:${taka.takaNo}:${index}`}>
                        <td>{taka.colour}</td>
                        <td>{taka.barcode}</td>
                        <td>{taka.lotNo}</td>
                        <td>{taka.takaNo}</td>
                        <td className="text-right">{quantity(taka.stock)}</td>
                        <td>{taka.mill}</td>
                        <td>{taka.billNo}</td>
                        <td>{taka.billDate}</td>
                      </tr>
                    )) : <EmptyTableRow columns={8}>No Taka rows match this search.</EmptyTableRow>}
                  </tbody>
                  <tfoot><tr><th colSpan={4} scope="row">Matching total</th><td className="text-right">{quantity(visibleTakaStock)}</td><td colSpan={3} /></tr></tfoot>
                </table>
              </div>
            </>
          ) : null
        ) : selection?.kind === "orders" ? (
          <>
            <p className="muted">{selection.partyName} · {selection.itemCode} · {selection.colour}</p>
            <div className="table-wrap">
              <table className="data-table">
                <caption>Order lines for this party, item, and colour</caption>
                <thead>
                  <tr>
                    <th scope="col">Order ID</th>
                    <th scope="col">Client Order ID</th>
                    <th scope="col">Date</th>
                    <th scope="col">Barcode</th>
                    <th scope="col">Lot</th>
                    <th scope="col">Taka</th>
                    <th className="text-right" scope="col">Order Qty</th>
                    <th className="text-right" scope="col">Actual Mtrs</th>
                    <th scope="col">State</th>
                  </tr>
                </thead>
                <tbody>
                  {orderLines.length ? orderLines.map((line, index) => (
                    <tr key={`${line.orderId}:${line.clientOrderId}:${line.barcode}:${index}`}>
                      <td>{line.orderId}</td>
                      <td>{line.clientOrderId}</td>
                      <td>{line.date}</td>
                      <td>{line.barcode}</td>
                      <td>{line.lotNo}</td>
                      <td>{line.takaNo}</td>
                      <td className="text-right">{quantity(line.qty)}</td>
                      <td className="text-right">{quantity(line.actualMtrs)}</td>
                      <td>{line.state}</td>
                    </tr>
                  )) : <EmptyTableRow columns={9}>No matching pending order lines were found.</EmptyTableRow>}
                </tbody>
                <tfoot>
                  <tr>
                    <th colSpan={6} scope="row">Total</th>
                    <td className="text-right">{quantity(orderLines.reduce((total, line) => total + line.qty, 0))}</td>
                    <td className="text-right">{quantity(orderLines.reduce((total, line) => total + line.actualMtrs, 0))}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        ) : null}
      </Modal>
    </PageFrame>
  );
}
