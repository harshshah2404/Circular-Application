"use client";

import { useMemo, useRef, useState, type FormEvent } from "react";
import {
  generatePickSlipAction,
  getSaleOrderPdfAction,
  reconcileInvoicesAction,
  refreshSalesDataAction,
  searchOrderTrackerAction,
  submitSalesOrderAction,
} from "@/app/actions/sales";
import ConfirmationPrompt from "@/components/ui/confirmation-prompt";
import Modal from "@/components/ui/modal";
import {
  EmptyTableRow,
  Field,
  ModuleHeader,
  PageFrame,
  StatusAlert,
  TabNav,
} from "@/components/ui/primitives";
import type {
  DuplicatePickInfo,
  GetSaleOrderPdfResult,
  PickSlip,
  SalesBootstrap,
  SalesOrderItemInput,
  SaleOrderDoc,
  TrackedOrderResult,
} from "@/lib/sales-types";

const salesTabs = [
  { id: "entry", label: "1. New Sales Order" },
  { id: "pickslip", label: "2. Pick Slip Generator" },
  { id: "reconcile", label: "3. ERP Invoice Reconcile" },
  { id: "tracker", label: "4. Order Tracker" },
];

type SalesLine = {
  id: number;
  itemCode: string;
  colours: string;
  qty: string;
  rate: string;
};

function firstLine(): SalesLine {
  return { id: 1, itemCode: "", colours: "", qty: "", rate: "" };
}

export default function SalesOffice({ initialData }: { initialData: SalesBootstrap }) {
  const [bootstrap, setBootstrap] = useState(initialData);
  const [salesData, setSalesData] = useState(initialData.salesData);
  const [tab, setTab] = useState("entry");
  const [orderId, setOrderId] = useState(String(initialData.salesData.nextOrderId));
  const [orderDate, setOrderDate] = useState(new Date().toISOString().slice(0, 10));
  const [partyName, setPartyName] = useState("");
  const [clientOrderId, setClientOrderId] = useState("");
  const [appendExisting, setAppendExisting] = useState(false);
  const [lines, setLines] = useState<SalesLine[]>([firstLine()]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success" | "info"; text: string } | null>(null);
  const [lastSaleOrderDoc, setLastSaleOrderDoc] = useState<SaleOrderDoc | null>(null);
  const [pdfPreview, setPdfPreview] = useState<GetSaleOrderPdfResult | null>(null);
  const printFrame = useRef<HTMLIFrameElement>(null);
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [duplicatePrompt, setDuplicatePrompt] = useState<DuplicatePickInfo[]>([]);
  const [pickSlips, setPickSlips] = useState<PickSlip[]>([]);
  const [invoiceNumbers, setInvoiceNumbers] = useState<Record<string, string>>({});
  const [trackerQuery, setTrackerQuery] = useState("");
  const [trackedOrders, setTrackedOrders] = useState<TrackedOrderResult[] | null>(null);

  const totalQty = useMemo(
    () => lines.reduce((total, line) => total + (Number(line.qty) || 0) * shadeCount(line.colours), 0),
    [lines],
  );
  const maskRates = bootstrap.role === "Floor";

  function updateLine(id: number, key: keyof Omit<SalesLine, "id">, value: string) {
    setLines((current) => current.map((line) => line.id === id ? { ...line, [key]: value } : line));
  }

  async function saveSalesOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    const items: SalesOrderItemInput[] = lines.map((line) => ({
      itemCode: line.itemCode,
      colours: line.colours,
      qty: Number(line.qty) || 0,
      rate: maskRates ? 0 : Number(line.rate) || 0,
    }));
    try {
      const result = await submitSalesOrderAction({
        orderId,
        clientOrderId,
        partyName,
        date: orderDate,
        appendExisting,
        items,
      });
      if (result.status === "ERROR") {
        setMessage({ tone: "error", text: result.message });
        if (result.salesData) {
          setSalesData(result.salesData);
          setOrderId(String(result.salesData.nextOrderId));
        }
        return;
      }
      setSalesData(result.salesData);
      setOrderId(String(result.nextOrderId));
      setLines([firstLine()]);
      setClientOrderId("");
      setLastSaleOrderDoc(result.saleOrderDoc);
      setMessage({ tone: "success", text: result.message });
    } catch {
      setMessage({ tone: "error", text: "Sales Order could not be saved. Check your access and the Sheets connection." });
    } finally {
      setBusy(false);
    }
  }

  async function openSaleOrderPrint(orderIdToPrint: string, doc?: SaleOrderDoc) {
    setBusy(true);
    setMessage(null);
    try {
      const result = await getSaleOrderPdfAction({
        orderId: orderIdToPrint,
        ...(doc ? { saleOrderDoc: doc } : {}),
      });
      setPdfPreview(result);
      if (result.status === "ERROR") setMessage({ tone: "error", text: result.message });
    } catch {
      setMessage({ tone: "error", text: "Sale Order print preview could not be loaded." });
    } finally {
      setBusy(false);
    }
  }

  async function refreshSales() {
    setBusy(true);
    setMessage(null);
    try {
      const result = await refreshSalesDataAction();
      setBootstrap(result);
      setSalesData(result.salesData);
      setOrderId(String(result.salesData.nextOrderId));
      if (result.status === "ERROR") setMessage({ tone: "error", text: result.message ?? "Sales data could not be refreshed." });
      else setMessage({ tone: "success", text: "Sales data refreshed." });
    } catch {
      setMessage({ tone: "error", text: "Sales data could not be refreshed. Check your access and try again." });
    } finally {
      setBusy(false);
    }
  }

  async function generatePickSlips(allowReprint = false) {
    if (selectedOrderIds.length === 0) {
      setMessage({ tone: "error", text: "Select at least one open order first." });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const result = await generatePickSlipAction({ orderIds: selectedOrderIds, allowReprint });
      if (result.salesData) setSalesData(result.salesData);
      if (result.status === "DUPLICATE_PICK_CONFIRM") {
        setDuplicatePrompt(result.duplicates);
        return;
      }
      if (result.status === "ERROR") {
        setMessage({ tone: "error", text: result.message });
        return;
      }
      setPickSlips(result.pickSlips);
      setDuplicatePrompt([]);
      setMessage({ tone: "success", text: result.message });
    } catch {
      setMessage({ tone: "error", text: "Pick Slips could not be generated. Refresh and retry." });
    } finally {
      setBusy(false);
    }
  }

  async function reconcileInvoices(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const updates = salesData.uninvoicedSlips
      .map((slip) => ({
        slipNo: slip.slipNo,
        systemOrders: slip.systemOrders,
        partyName: slip.partyName,
        erpInvoiceNo: String(invoiceNumbers[slip.slipNo] ?? "").trim(),
      }))
      .filter((update) => update.erpInvoiceNo);
    setBusy(true);
    setMessage(null);
    try {
      const result = await reconcileInvoicesAction({ updates });
      if (result.salesData) setSalesData(result.salesData);
      if (result.status === "ERROR") {
        setMessage({ tone: "error", text: result.message });
        return;
      }
      setInvoiceNumbers({});
      setMessage({ tone: "success", text: result.message });
    } catch {
      setMessage({ tone: "error", text: "Invoice reconciliation failed. Refresh and retry." });
    } finally {
      setBusy(false);
    }
  }

  async function searchTracker(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const result = await searchOrderTrackerAction({ query: trackerQuery });
      setTrackedOrders(result.status === "SUCCESS" ? result.orders : []);
      setMessage({
        tone: result.status === "SUCCESS" ? "success" : "info",
        text: result.message,
      });
    } catch {
      setTrackedOrders([]);
      setMessage({ tone: "error", text: "Order Tracker search failed. Check your access and try again." });
    } finally {
      setBusy(false);
    }
  }

  function toggleOrder(orderIdToToggle: string) {
    setSelectedOrderIds((current) => current.includes(orderIdToToggle)
      ? current.filter((value) => value !== orderIdToToggle)
      : [...current, orderIdToToggle]);
  }

  return (
    <PageFrame>
      <ModuleHeader
        title="Sales Order & Dispatch Office"
        subtitle="Sales order entry, pick slips, ERP invoice reconciliation, and order lifecycle tracking."
        actions={<button className="button button-secondary" disabled={busy} onClick={refreshSales} type="button">{busy ? "Working…" : "Refresh data"}</button>}
      />
      {bootstrap.status === "ERROR" ? <StatusAlert tone="warning" title="Sales data unavailable">{bootstrap.message}</StatusAlert> : null}
      {bootstrap.role === "Unauthorized" ? (
        <StatusAlert tone="error" title="Access denied">{bootstrap.message ?? "Ask an administrator to grant Sales access."}</StatusAlert>
      ) : null}
      {message ? <StatusAlert tone={message.tone} title={message.tone === "error" ? "Action needed" : undefined}>{message.text}</StatusAlert> : null}
      <TabNav activeId={tab} items={salesTabs} label="Sales workflows" onChange={setTab} />

      {tab === "entry" ? (
        <form className="section-card section-gap-top" onSubmit={saveSalesOrder}>
          <div className="section-label">Order Header</div>
          <div className="field-grid">
            <Field label="Order No *" span={2} hint="Automatically set to the next available ID.">
              <input autoComplete="off" className="mono" onChange={(event) => setOrderId(event.currentTarget.value)} required value={orderId} />
            </Field>
            <Field label="Order Date *" span={3}>
              <input onChange={(event) => setOrderDate(event.currentTarget.value)} required type="date" value={orderDate} />
            </Field>
            <Field label="Party Name *" span={4}>
              <select onChange={(event) => setPartyName(event.currentTarget.value)} required value={partyName}>
                <option value="">Select a party</option>
                {bootstrap.parties.map((party) => <option key={party} value={party}>{party}</option>)}
              </select>
            </Field>
            <Field label="Customer PO / Order ID" span={3}>
              <input autoComplete="off" className="mono" onChange={(event) => setClientOrderId(event.currentTarget.value)} value={clientOrderId} />
            </Field>
          </div>
          <label className="sales-checkbox section-gap-subsection">
            <input checked={appendExisting} onChange={(event) => setAppendExisting(event.currentTarget.checked)} type="checkbox" />
            Append lines to an existing Order No
          </label>

          <div className="section-label section-gap-subsection">Order Lines</div>
          {lines.map((line) => (
            <div className="inline-row sales-order-line" key={line.id}>
              <label className="field">
                <span className="field-label">Quality / Item Code *</span>
                <select onChange={(event) => updateLine(line.id, "itemCode", event.currentTarget.value)} required value={line.itemCode}>
                  <option value="">Select quality</option>
                  {bootstrap.qualities.map((quality) => <option key={quality} value={quality}>{quality}</option>)}
                </select>
              </label>
              <label className="field">
                <span className="field-label">Shades *</span>
                <input onChange={(event) => updateLine(line.id, "colours", event.currentTarget.value)} placeholder="e.g. 01, C02, 105" required value={line.colours} />
                <span className="field-hint">Enter comma-separated shade codes.</span>
              </label>
              <label className="field">
                <span className="field-label">Qty per shade (Mtrs) *</span>
                <input min="0.01" onChange={(event) => updateLine(line.id, "qty", event.currentTarget.value)} required step="0.01" type="number" value={line.qty} />
              </label>
              {maskRates ? (
                <div className="field"><span className="field-label">Rate</span><span className="muted">Hidden for Floor role</span></div>
              ) : (
                <label className="field">
                  <span className="field-label">Rate / Mtr</span>
                  <input min="0" onChange={(event) => updateLine(line.id, "rate", event.currentTarget.value)} step="0.01" type="number" value={line.rate} />
                </label>
              )}
              {lines.length > 1 ? (
                <button aria-label="Remove sales order line" className="button button-danger button-small" onClick={() => setLines((current) => current.filter((entry) => entry.id !== line.id))} type="button">Remove</button>
              ) : <span />}
            </div>
          ))}
          <div className="flex-between flex-gap-small">
            <button className="button button-secondary button-small" onClick={() => setLines((current) => [...current, { ...firstLine(), id: Date.now() }])} type="button">+ Add order line</button>
            <strong className="mono">Total: {totalQty.toFixed(2)} mtrs</strong>
          </div>
          <div className="form-actions">
            <button className="button button-primary" disabled={busy || bootstrap.role === "Unauthorized"} type="submit">{busy ? "Saving…" : "Save sales order"}</button>
            {lastSaleOrderDoc ? <button className="button button-secondary" disabled={busy} onClick={() => openSaleOrderPrint(lastSaleOrderDoc.orderId, lastSaleOrderDoc)} type="button">Preview / Print saved order</button> : null}
          </div>
        </form>
      ) : tab === "pickslip" ? (
        <section className="section-card section-gap-top">
          <h2 className="section-label">Pick Slip Generator</h2>
          <p className="muted">Select orders to prepare FIFO roll suggestions. Orders with a previous print require confirmation before reprinting.</p>
          <div className="table-wrap">
            <table className="data-table">
              <caption>Open sales orders available for picking</caption>
              <thead><tr><th scope="col">Select</th><th scope="col">Order #</th><th scope="col">Party</th><th scope="col">Order Date</th><th scope="col">Lines</th><th scope="col">Pending Mtrs</th><th scope="col">Pick prints</th></tr></thead>
              <tbody>
                {salesData.openOrders.length ? salesData.openOrders.map((order) => (
                  <tr key={order.orderId}>
                    <td><input aria-label={`Select order ${order.orderId}`} checked={selectedOrderIds.includes(order.orderId)} onChange={() => toggleOrder(order.orderId)} type="checkbox" /></td>
                    <td className="mono">{order.orderId}</td>
                    <td>{order.partyName}</td>
                    <td>{order.date}</td>
                    <td>{order.lineCount}</td>
                    <td className="mono">{order.totalQty.toFixed(2)}</td>
                    <td><span className="sales-count-badge">{order.pickPrintCount}</span></td>
                  </tr>
                )) : <EmptyTableRow columns={7}>No open sales orders loaded.</EmptyTableRow>}
              </tbody>
            </table>
          </div>
          <div className="form-actions">
            <button className="button button-primary" disabled={busy || selectedOrderIds.length === 0} onClick={() => generatePickSlips()} type="button">{busy ? "Generating…" : `Generate Pick Slip${selectedOrderIds.length === 1 ? "" : "s"}`}</button>
          </div>
          {pickSlips.length > 0 ? <PickSlipPreview slips={pickSlips} onPrint={() => window.print()} /> : null}
        </section>
      ) : tab === "reconcile" ? (
        <form className="section-card section-gap-top" onSubmit={reconcileInvoices}>
          <h2 className="section-label">ERP Invoice Reconciliation</h2>
          <p className="muted">Enter invoice numbers for dispatch slips. Matching shipped lines are stamped in Column N only.</p>
          <div className="table-wrap">
            <table className="data-table">
              <caption>Un-invoiced Dispatch Slips</caption>
              <thead><tr><th scope="col">Slip Date</th><th scope="col">Slip No</th><th scope="col">Party</th><th scope="col">System Orders</th><th scope="col">Client Orders</th><th scope="col">Takas</th><th scope="col">Meters</th><th scope="col">ERP Invoice No</th></tr></thead>
              <tbody>
                {salesData.uninvoicedSlips.length ? salesData.uninvoicedSlips.map((slip) => (
                  <tr key={`${slip.slipNo}-${slip.sheetRow}`}>
                    <td>{slip.timestamp}</td>
                    <td className="mono">{slip.slipNo}</td>
                    <td>{slip.partyName}</td>
                    <td>{slip.systemOrders}</td>
                    <td>{slip.clientOrders}</td>
                    <td>{slip.totalTakas}</td>
                    <td className="mono">{slip.totalMtrs.toFixed(2)}</td>
                    <td><input aria-label={`ERP Invoice No for slip ${slip.slipNo}`} autoComplete="off" onChange={(event) => setInvoiceNumbers((current) => ({ ...current, [slip.slipNo]: event.currentTarget.value }))} value={invoiceNumbers[slip.slipNo] ?? ""} /></td>
                  </tr>
                )) : <EmptyTableRow columns={8}>No un-invoiced Dispatch Slips.</EmptyTableRow>}
              </tbody>
            </table>
          </div>
          <div className="form-actions">
            <button className="button button-primary" disabled={busy || salesData.uninvoicedSlips.length === 0} type="submit">{busy ? "Reconciling…" : "Reconcile invoices"}</button>
          </div>
        </form>
      ) : (
        <section className="section-card section-gap-top">
          <h2 className="section-label">Order Lifecycle Tracker & Reprint</h2>
          <form className="field-grid align-end field-grid-bottom-gap" onSubmit={searchTracker}>
            <Field label="Order number, customer PO or party" span={8}>
              <input autoComplete="off" onChange={(event) => setTrackerQuery(event.currentTarget.value)} placeholder="Search tracked orders" value={trackerQuery} />
            </Field>
            <div className="field field-span-4">
              <span className="field-label">Search tracker</span>
              <button className="button button-primary" disabled={busy || !trackerQuery.trim()} type="submit">{busy ? "Searching…" : "Search"}</button>
            </div>
          </form>
          {trackedOrders?.length ? (
            <div className="sales-tracker-list">
              {trackedOrders.map((order) => (
                <TrackedOrderCard key={order.orderId} maskRates={maskRates} onPrint={() => openSaleOrderPrint(order.orderId, order.saleOrderDoc)} order={order} />
              ))}
            </div>
          ) : trackedOrders ? <p className="muted">No matching orders. Try an Order No, customer PO, or a longer party name.</p> : null}
        </section>
      )}

      <ConfirmationPrompt
        confirmLabel="Generate versioned reprint"
        message={`A pick slip has already been printed for ${duplicatePrompt.map((item) => `#${item.orderId} (${item.count}x)`).join(", ")}. Continue with a versioned reprint?`}
        onCancel={() => setDuplicatePrompt([])}
        onConfirm={() => {
          setDuplicatePrompt([]);
          void generatePickSlips(true);
        }}
        open={duplicatePrompt.length > 0}
        title="Confirm Pick Slip reprint"
      />
      <Modal onClose={() => setPdfPreview(null)} open={pdfPreview !== null} title={pdfPreview?.pdfFileName || "Sale Order print preview"}>
        {pdfPreview?.status === "SUCCESS" ? (
          <div className="sales-pdf-preview">
            {pdfPreview.pdfUrl ? (
              <div className="form-actions">
                <a className="button button-primary" href={pdfPreview.pdfUrl} rel="noreferrer" target="_blank">Open saved PDF</a>
              </div>
            ) : (
              <>
                <p className="muted">{pdfPreview.message}</p>
                <iframe
                  ref={printFrame}
                  sandbox="allow-same-origin allow-modals"
                  srcDoc={pdfPreview.htmlContent}
                  title={`Print preview for order ${pdfPreview.orderId}`}
                />
                <div className="form-actions">
                  <button className="button button-primary" onClick={() => {
                    printFrame.current?.contentWindow?.focus();
                    printFrame.current?.contentWindow?.print();
                  }} type="button">Print / Save as PDF</button>
                </div>
              </>
            )}
          </div>
        ) : <StatusAlert tone="error">{pdfPreview?.message ?? "The print preview could not be prepared."}</StatusAlert>}
      </Modal>
    </PageFrame>
  );
}

function shadeCount(colours: string): number {
  return colours.split(",").filter((shade) => shade.trim()).length;
}

function PickSlipPreview({ slips, onPrint }: { slips: PickSlip[]; onPrint: () => void }) {
  return (
    <section className="sales-pickslip-result section-gap-subsection">
      <div className="flex-between flex-gap-small">
        <h3 className="section-label">Generated Pick Slip(s)</h3>
        <button className="button button-secondary" onClick={onPrint} type="button">Print Pick Slip(s)</button>
      </div>
      <div id="pick-slip-print">
        {slips.map((slip) => (
          <article className="sales-pick-slip" key={slip.displayOrderNo}>
            <header className="flex-between">
              <div><h3>Pick Slip #{slip.displayOrderNo}</h3><p>{slip.partyName} · {slip.orderDate} · {slip.packType}</p></div>
              <strong className={slip.statusLabel === "Fully Allocated" ? "sales-status-good" : "sales-status-warning"}>{slip.statusLabel}</strong>
            </header>
            <p>Customer PO: {slip.clientOrderId || "—"} · Printed: {slip.printedAt}</p>
            <div className="table-wrap"><table className="data-table">
              <caption>Roll suggestions for order {slip.displayOrderNo}</caption>
              <thead><tr><th scope="col">Quality</th><th scope="col">Colour</th><th scope="col">Order Qty</th><th scope="col">Staged Barcode</th><th scope="col">Suggested FIFO Rolls</th></tr></thead>
              <tbody>{slip.lines.map((line, index) => (
                <tr key={`${line.itemCode}-${line.colour}-${index}`}><td>{line.itemCode}</td><td>{line.colour}</td><td>{line.qty.toFixed(2)}</td><td className="mono">{line.stagedBarcode || "—"}</td><td>{line.suggestedRolls}</td></tr>
              ))}</tbody>
            </table></div>
            <p className="mono">Target: {slip.totalTargetQty.toFixed(2)}m · Available match: {slip.totalAvailableMatch.toFixed(2)}m</p>
          </article>
        ))}
      </div>
    </section>
  );
}

function TrackedOrderCard({
  order,
  maskRates,
  onPrint,
}: {
  order: TrackedOrderResult;
  maskRates: boolean;
  onPrint: () => void;
}) {
  const stageTotals = order.lines.reduce<Record<string, number>>((totals, line) => {
    const stage = line.stage === "DISCARD_PENDING" ? "DISCARDED" : line.stage;
    totals[stage] = (totals[stage] ?? 0) + line.orderQty;
    return totals;
  }, {});
  return (
    <article className="sales-tracker-card">
      <div className="flex-between flex-gap-small">
        <div><h3>Order #{order.orderId}</h3><p>{order.partyName} · {order.date} · Customer PO: {order.clientOrderId || "—"}</p></div>
        <div className="form-actions">
          {order.pdfUrl && !maskRates ? <a className="button button-secondary button-small" href={order.pdfUrl} rel="noreferrer" target="_blank">Saved PDF</a> : null}
          <button className="button button-primary button-small" onClick={onPrint} type="button">Preview / Print Sale Order</button>
        </div>
      </div>
      <div className="sales-stage-summary">
        {(["OPEN", "STAGED_CUT", "ALLOTTED", "SHIPPED", "DISCARDED"] as const).map((stage) => (
          <div key={stage}><span>{stage.replace("_", " ")}</span><strong>{(stageTotals[stage] ?? 0).toFixed(2)}m</strong></div>
        ))}
      </div>
      <p className="mono">Open {order.openMtrs.toFixed(2)}m · Allotted {order.allottedMtrs.toFixed(2)}m · Shipped {order.shippedMtrs.toFixed(2)}m · Discarded {order.discardedMtrs.toFixed(2)}m</p>
      <div className="table-wrap"><table className="data-table">
        <caption>Order {order.orderId} stage lines</caption>
        <thead><tr><th scope="col">Stage</th><th scope="col">Quality</th><th scope="col">Colour</th><th scope="col">Order Mtrs</th><th scope="col">Actual Mtrs</th><th scope="col">Lot / Taka</th><th scope="col">Invoice</th>{!maskRates ? <th scope="col">Rate</th> : null}</tr></thead>
        <tbody>{order.lines.map((line, index) => (
          <tr key={`${line.stage}-${line.itemCode}-${line.colour}-${index}`}>
            <td>{line.stage.replace("_", " ")}</td><td>{line.itemCode}</td><td>{line.colour}</td><td>{line.orderQty.toFixed(2)}</td><td>{line.actualMtrs.toFixed(2)}</td><td>{[line.lotNo, line.takaNo].filter(Boolean).join(" / ") || "—"}</td><td>{line.erpInvoice || "—"}</td>{!maskRates ? <td>{line.rate?.toFixed(2) ?? "—"}</td> : null}
          </tr>
        ))}</tbody>
      </table></div>
      <div className="sales-slip-list">
        <strong>Dispatch slips:</strong>{" "}
        {order.slips.length ? order.slips.map((slip) => (
          <span className="sales-slip-badge" key={`${slip.slipNo}-${slip.date}`}>{slip.slipNo} · {slip.date}{slip.erpInvoice ? ` · Invoice ${slip.erpInvoice}` : ""}</span>
        )) : <span className="muted">None</span>}
      </div>
      <details className="sales-doc-preview">
        <summary>Sale Order document preview</summary>
        <p>{order.saleOrderDoc.partyName} · {order.saleOrderDoc.date} · {order.saleOrderDoc.totalShades} shade(s) · {order.saleOrderDoc.grandQty.toFixed(2)}m</p>
        {order.saleOrderDoc.groups.map((group) => (
          <p key={`${group.slNo}-${group.itemCode}`}>{group.slNo}. {group.itemCode}: {group.shades.join(", ")} · {group.qtyPerShade.toFixed(2)}m per shade{!maskRates ? ` · Rate ${group.rate.toFixed(2)}` : ""}</p>
        ))}
      </details>
    </article>
  );
}
