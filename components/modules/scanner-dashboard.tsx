"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Modal from "@/components/ui/modal";
import QrScannerPanel from "@/components/ui/qr-scanner-panel";
import QrPhotoInput from "@/components/ui/qr-photo-input";
import FloorExceptionsPanel from "@/components/modules/floor-exceptions-panel";
import {
  discardOrderLineAction,
  generateDispatchSlipAction,
  lookupRollAction,
  lookupRollsBatchAction,
  processAllottedAction,
  processOrderBatchAction,
  refreshScannerDataAction,
  scanOrderCutAction,
  type ScanOrderCutPayload,
} from "@/app/actions/scanner";
import type {
  LookupRollResult,
  LookupRollsBatchResult,
  DispatchSlip,
  AllottedLineItem,
  OrderLineItem,
  PuthaSticker,
  ProcessBatchActionResult,
  ScanOrderCutActionResult,
  ScannerData,
  ScannerDataResult,
  ScannerRole,
} from "@/lib/scanner-types";
import type { FloorExceptionBootstrap } from "@/lib/floor-exceptions-types";
import { EmptyTableRow, Field, ModuleHeader, PageFrame, StatusAlert, TabNav } from "@/components/ui/primitives";

const scannerTabs = [
  { id: "cuts", label: "1. Order Cuts" },
  { id: "allotted", label: "2. Allotted & Dispatch" },
  { id: "exceptions", label: "3. Fent / RF / Returns" },
];

const emptyScannerData: ScannerData = {
  status: "SUCCESS",
  openOrders: [],
  orderLines: [],
  stagedCount: 0,
  discardCount: 0,
  allottedLines: [],
  pendingDispatchCount: 0,
  pendingDispatchPreview: [],
};

function dataOrEmpty(data: ScannerDataResult): ScannerData {
  return data.status === "SUCCESS" ? data : emptyScannerData;
}

function splitBarcodes(value: string): string[] {
  return value.split(/[,;\n]+/).map((barcode) => barcode.trim()).filter(Boolean);
}

function OrderStateBadge({ state }: { state: OrderLineItem["state"] }) {
  return <span className={`scanner-state scanner-state-${state.toLowerCase()}`}>{state}</span>;
}

export default function ScannerDashboard({
  initialData,
  role,
  floorExceptionData,
}: {
  initialData: ScannerDataResult;
  role: ScannerRole;
  floorExceptionData: FloorExceptionBootstrap;
}) {
  const router = useRouter();
  const [tab, setTab] = useState("cuts");
  const [scannerData, setScannerData] = useState(initialData);
  const [selectedOrderId, setSelectedOrderId] = useState("");
  const [actualCut, setActualCut] = useState("");
  const [barcode, setBarcode] = useState("");
  const [singleLookupBarcode, setSingleLookupBarcode] = useState("");
  const [singleLookup, setSingleLookup] = useState<LookupRollResult | null>(null);
  const [batchLookupValue, setBatchLookupValue] = useState("");
  const [batchLookup, setBatchLookup] = useState<LookupRollsBatchResult | null>(null);
  const [scanMessage, setScanMessage] = useState<{ tone: "success" | "warning" | "error"; text: string } | null>(null);
  const [pendingScan, setPendingScan] = useState<ScanOrderCutPayload | null>(null);
  const [cutPrompt, setCutPrompt] = useState<Extract<ScanOrderCutActionResult, { status: "CUT_CONFIRM" }> | null>(null);
  const [variancePrompt, setVariancePrompt] = useState<Extract<ScanOrderCutActionResult, { status: "VARIANCE_CONFIRM" }> | null>(null);
  const [partialPrompt, setPartialPrompt] = useState<Extract<ProcessBatchActionResult, { status: "PARTIAL_CONFIRM" }> | null>(null);
  const [pendingPartialOrderId, setPendingPartialOrderId] = useState("");
  const [allottedActions, setAllottedActions] = useState<Record<number, { action: string; targetOrderId: string }>>({});
  const [allottedSearch, setAllottedSearch] = useState("");
  const [allottedMessage, setAllottedMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [puthaStickers, setPuthaStickers] = useState<PuthaSticker[]>([]);
  const [dispatchPartyFilter, setDispatchPartyFilter] = useState("");
  const [dispatchMessage, setDispatchMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [dispatchSlips, setDispatchSlips] = useState<DispatchSlip[]>([]);
  const [printTarget, setPrintTarget] = useState<"PUTHA" | "DISPATCH" | null>(null);
  const [pending, startTransition] = useTransition();

  const data = dataOrEmpty(scannerData);
  const visibleOrderLines = useMemo(
    () => data.orderLines.filter((line) => !selectedOrderId || line.orderId === selectedOrderId),
    [data.orderLines, selectedOrderId],
  );
  const visibleAllottedLines = useMemo(() => {
    const query = allottedSearch.trim().toLocaleLowerCase();
    return data.allottedLines.filter((line) =>
      !query || [
        line.orderId,
        line.partyName,
        line.itemCode,
        line.colour,
        line.barcode,
      ].some((value) => value.toLocaleLowerCase().includes(query)),
    );
  }, [allottedSearch, data.allottedLines]);
  const selectableOrders = data.openOrders;
  const visibleDispatchRows = useMemo(() => {
    const filter = dispatchPartyFilter.trim().toUpperCase();
    return data.pendingDispatchPreview.filter((line) => !filter || line.partyName.toUpperCase() === filter);
  }, [data.pendingDispatchPreview, dispatchPartyFilter]);

  function applyScannerData(result: ScannerDataResult) {
    setScannerData(result);
    router.refresh();
  }

  function stageCuts(payload: ScanOrderCutPayload) {
    startTransition(async () => {
      const result = await scanOrderCutAction(payload);
      setScannerData(result.scannerData);
      if (result.status === "CUT_CONFIRM") {
        setPendingScan(payload);
        setCutPrompt(result);
        setScanMessage({ tone: "warning", text: result.message });
      } else if (result.status === "VARIANCE_CONFIRM") {
        setPendingScan(payload);
        setVariancePrompt(result);
        setScanMessage({ tone: "warning", text: result.message });
      } else {
        setCutPrompt(null);
        setVariancePrompt(null);
        setPendingScan(null);
        setScanMessage({
          tone: result.status === "ERROR" ? "error" : result.status === "PARTIAL_SUCCESS" ? "warning" : "success",
          text: result.message,
        });
        if (result.status === "SUCCESS" || result.status === "PARTIAL_SUCCESS") router.refresh();
      }
    });
  }

  function submitCut(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setScanMessage(null);
    stageCuts({
      orderId: selectedOrderId,
      barcode,
      ...(actualCut.trim() ? { actualCut: Number(actualCut) } : {}),
    });
  }

  function confirmBlankCut(mode: "ORDER_QTY" | "ROLL_STOCK") {
    if (!pendingScan) return;
    setCutPrompt(null);
    stageCuts({ ...pendingScan, blankCutMode: mode });
  }

  function resolveVariance(resolution: "SPLIT" | "FORCE_CLOSE") {
    if (!pendingScan) return;
    setVariancePrompt(null);
    stageCuts({ ...pendingScan, varianceResolution: resolution });
  }

  function discardLine(line: OrderLineItem, undo: boolean) {
    startTransition(async () => {
      const result = await discardOrderLineAction({ sheetRow: line.sheetRow, orderId: line.orderId, undo });
      applyScannerData(result.scannerData);
      setScanMessage({ tone: result.status === "SUCCESS" ? "success" : "error", text: result.message });
    });
  }

  function commitBatch(partialPolicy?: "KEEP_OPEN" | "CANCEL_REMAINING") {
    startTransition(async () => {
      const result = await processOrderBatchAction({
        ...((partialPolicy && partialPrompt) ? (pendingPartialOrderId ? { orderId: pendingPartialOrderId } : {}) : selectedOrderId ? { orderId: selectedOrderId } : {}),
        ...(partialPolicy ? { partialPolicy } : {}),
      });
      setScannerData(result.scannerData);
      if (result.status === "PARTIAL_CONFIRM") {
        setPartialPrompt(result);
        setPendingPartialOrderId(selectedOrderId);
        setScanMessage({ tone: "warning", text: result.message });
      } else {
        setPartialPrompt(null);
        setPendingPartialOrderId("");
        setScanMessage({ tone: result.status === "SUCCESS" ? "success" : "error", text: result.message });
        if (result.status === "SUCCESS") router.refresh();
      }
    });
  }

  function refreshScanner() {
    startTransition(async () => {
      const result = await refreshScannerDataAction();
      setScannerData(result);
      if (result.status === "ERROR") setScanMessage({ tone: "error", text: result.message });
      router.refresh();
    });
  }

  function lookupSingle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => setSingleLookup(await lookupRollAction(singleLookupBarcode)));
  }

  function lookupBatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => setBatchLookup(await lookupRollsBatchAction(splitBarcodes(batchLookupValue))));
  }

  function updateAllottedAction(
    sheetRow: number,
    update: Partial<{ action: string; targetOrderId: string }>,
  ) {
    setAllottedActions((current) => ({
      ...current,
      [sheetRow]: {
        action: current[sheetRow]?.action ?? "",
        targetOrderId: current[sheetRow]?.targetOrderId ?? "",
        ...update,
      },
    }));
  }

  function submitAllottedActions() {
    const items = Object.entries(allottedActions)
      .filter(([, choice]) => choice.action)
      .map(([sheetRow, choice]) => ({
        sheetRow: Number(sheetRow),
        action: choice.action === "R" ? `R-${choice.targetOrderId.trim()}` : choice.action,
      }));
    startTransition(async () => {
      const result = await processAllottedAction({ items });
      setScannerData(result.scannerData);
      setAllottedMessage({ tone: result.status === "SUCCESS" ? "success" : "error", text: result.message });
      if (result.status === "SUCCESS") {
        setPuthaStickers(result.puthaStickers);
        setAllottedActions({});
        router.refresh();
      }
    });
  }

  function generateDispatchSlips() {
    startTransition(async () => {
      const result = await generateDispatchSlipAction({
        ...(dispatchPartyFilter.trim() ? { partyName: dispatchPartyFilter.trim() } : {}),
      });
      setScannerData(result.scannerData);
      setDispatchMessage({ tone: result.status === "SUCCESS" ? "success" : "error", text: result.message });
      if (result.status === "SUCCESS") {
        setDispatchSlips(result.slips);
        router.refresh();
      }
    });
  }

  function printDocuments(target: "PUTHA" | "DISPATCH") {
    setPrintTarget(target);
    window.setTimeout(() => window.print(), 0);
  }

  function appendScannedCodes(codes: string[]) {
    const incoming = [...new Set(codes.map((code) => code.trim().toUpperCase()).filter(Boolean))];
    if (!incoming.length) return;
    setBarcode((current) => {
      const merged = [...new Set([...splitBarcodes(current).map((code) => code.toUpperCase()), ...incoming])];
      return `${merged.join(", ")}, `;
    });
    setBatchLookupValue(incoming.join(", "));
    startTransition(async () => {
      try {
        setBatchLookup(await lookupRollsBatchAction(incoming));
      } catch (error) {
        console.error("Could not look up photo-scanned rolls.", error);
        setBatchLookup({
          status: "ERROR",
          message: "Scanned rolls were added, but their details could not be loaded. Use Look up batch to retry.",
        });
      }
    });
  }

  function removeQueuedCode(codeToRemove: string) {
    setBarcode((current) => {
      const remaining = splitBarcodes(current).filter((code) => code.toUpperCase() !== codeToRemove);
      return remaining.length ? `${remaining.join(", ")}, ` : "";
    });
  }

  function inspectQueuedCode(code: string) {
    setSingleLookupBarcode(code);
    startTransition(async () => setSingleLookup(await lookupRollAction(code)));
  }

  return (
    <PageFrame>
      <ModuleHeader
        title="Scanner Dashboard"
        subtitle="Order cuts, roll lookup, staged lines, allotment, and dispatch queue."
        actions={
          <button className="button button-secondary button-small" disabled={pending} onClick={refreshScanner} type="button">
            {pending ? "Refreshing…" : "↻ Sync"}
          </button>
        }
      />
      {scannerData.status === "ERROR" ? <StatusAlert tone="error" title="Scanner data unavailable">{scannerData.message}</StatusAlert> : null}
      <div className="scanner-summary" aria-label="Scanner summary">
        <div><span>Open orders</span><strong>{data.openOrders.length}</strong></div>
        <div><span>Staged lines</span><strong>{data.stagedCount}</strong></div>
        <div><span>Discard lines</span><strong>{data.discardCount}</strong></div>
        <div><span>Pending dispatch slips</span><strong>{data.pendingDispatchCount}</strong></div>
      </div>
      <TabNav activeId={tab} items={scannerTabs} label="Scanner workflows" onChange={setTab} />

      {tab === "cuts" ? (
        <>
          <section className="section-card section-gap-top">
            <h2 className="section-label">Barcode Cut Terminal</h2>
            <p className="muted">Select an order, enter one or more roll codes, and confirm actual cut lengths before staging.</p>
            <form onSubmit={submitCut}>
              <div className="field-grid">
                <Field label="Open Sales Order (order number or party) *" span={5}>
                  <select onChange={(event) => setSelectedOrderId(event.currentTarget.value)} required value={selectedOrderId}>
                    <option value="">Select an open order</option>
                    {selectableOrders.map((order) => (
                      <option key={order.orderId} value={order.orderId}>
                        #{order.orderId} · {order.partyName || "No party"} · {order.openLines} open / {order.stagedLines} staged
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Actual Cut (Mtrs)" span={2} hint="Leave blank to choose Order Qty or Roll Stock.">
                  <input min="0.01" placeholder="Optional" step="0.01" onChange={(event) => setActualCut(event.currentTarget.value)} type="number" value={actualCut} />
                </Field>
                <Field label="Scan QR Code(s) *" span={5} hint="Comma, semicolon, or newline separated.">
                  <textarea autoComplete="off" className="mono scanner-code-input" onChange={(event) => setBarcode(event.currentTarget.value)} placeholder="L02799T01C31, L02799T03C31" required value={barcode} />
                </Field>
              </div>
              <div className="form-actions">
                <button className="button button-primary" disabled={pending || !selectedOrderId || !barcode.trim()} type="submit">
                  {pending ? "Staging…" : "Stage cuts"}
                </button>
              </div>
            </form>
            <p className="field-hint margin-none">Roll codes entered: {splitBarcodes(barcode).length}</p>
            {scanMessage ? <div className="scanner-action-message"><StatusAlert tone={scanMessage.tone}>{scanMessage.text}</StatusAlert></div> : null}
          </section>
          <QrScannerPanel onCodes={appendScannedCodes} />
          <section className="section-card">
            <h2 className="section-label">Scan a label photo</h2>
            <p className="muted">Capture one or more roll labels. Scanned rolls are added to the cut queue and looked up together.</p>
            <QrPhotoInput
              label="order cuts"
              maxNumberOfSymbols={12}
              mode="all"
              onCodes={appendScannedCodes}
              showPreview
            />
            {splitBarcodes(barcode).length ? (
              <div aria-label="Scanned roll queue" className="qr-code-queue">
                {splitBarcodes(barcode).map((code) => (
                  <span className="qr-code-queue-item mono" key={code}>
                    <button onClick={() => inspectQueuedCode(code)} type="button">{code}</button>
                    <button aria-label={`Remove ${code} from scan queue`} onClick={() => removeQueuedCode(code.toUpperCase())} type="button">×</button>
                  </span>
                ))}
              </div>
            ) : null}
          </section>

          <section className="section-card">
            <h2 className="section-label">Roll QR Lookup</h2>
            <div className="split-layout scanner-lookup-layout">
              <form className="scanner-lookup-form" onSubmit={lookupSingle}>
                <Field label="Single roll QR / barcode" span={12}>
                  <input autoComplete="off" className="mono" onChange={(event) => setSingleLookupBarcode(event.currentTarget.value)} placeholder="Scan or enter one code" required value={singleLookupBarcode} />
                </Field>
                <button className="button button-secondary button-small" disabled={pending || !singleLookupBarcode.trim()} type="submit">Look up roll</button>
                {singleLookup ? <RollLookupResult result={singleLookup} /> : null}
              </form>
              <form className="scanner-lookup-form" onSubmit={lookupBatch}>
                <Field label="Batch QR / barcode lookup" span={12} hint="Separate codes with commas, semicolons, or newlines.">
                  <textarea className="mono scanner-code-input" onChange={(event) => setBatchLookupValue(event.currentTarget.value)} placeholder="L02799T01C31&#10;L02799T03C31" value={batchLookupValue} />
                </Field>
                <button className="button button-secondary button-small" disabled={pending || !batchLookupValue.trim()} type="submit">Look up batch</button>
                {batchLookup ? <BatchLookupResult result={batchLookup} /> : null}
              </form>
            </div>
          </section>

          <section className="section-card">
            <div className="section-card-heading">
              <h2 className="section-label">Order Lines & Staged Cuts</h2>
              <div className="scanner-commit-control">
                <button className="button button-primary button-small" disabled={pending || data.stagedCount + data.discardCount === 0} onClick={() => commitBatch()} type="button">
                  Commit {selectedOrderId ? `Order #${selectedOrderId}` : "Batch"}
                </button>
              </div>
            </div>
            <div className="table-wrap"><table className="data-table">
              <caption>Open, staged, and discarded order lines</caption>
              <thead><tr><th>Order #</th><th>Party</th><th>Quality</th><th>Shade</th><th>Order Qty</th><th>Staged Roll / Taka</th><th>Actual Cut</th><th>State</th><th>Actions</th></tr></thead>
              <tbody>
                {visibleOrderLines.length ? visibleOrderLines.map((line) => (
                  <tr key={`${line.sheetRow}-${line.orderId}`}>
                    <td>{line.orderId}</td>
                    <td>{line.partyName}</td>
                    <td>{line.itemCode}</td>
                    <td>{line.colour}</td>
                    <td>{line.qty.toFixed(2)}{line.price === null ? "" : ` · ₹${line.price.toFixed(2)}`}</td>
                    <td>{line.state === "STAGED" ? `${line.barcode} · ${line.lotNo} / ${line.takaNo}` : "—"}</td>
                    <td>{line.actualMtrs > 0 ? `${line.actualMtrs.toFixed(2)}m` : "—"}</td>
                    <td><OrderStateBadge state={line.state} /></td>
                    <td className="scanner-row-actions">
                      {line.state === "OPEN" ? (
                        <button className="button button-secondary button-small" disabled={pending} onClick={() => discardLine(line, false)} type="button">Discard</button>
                      ) : line.state === "STAGED" ? (
                        <>
                          <button className="button button-secondary button-small" disabled={pending} onClick={() => discardLine(line, true)} type="button">Undo</button>
                          <button className="button button-secondary button-small" disabled={pending} onClick={() => discardLine(line, false)} type="button">Discard</button>
                        </>
                      ) : (
                        <button className="button button-secondary button-small" disabled={pending} onClick={() => discardLine(line, true)} type="button">Undo discard</button>
                      )}
                    </td>
                  </tr>
                )) : <EmptyTableRow columns={9}>{scannerData.status === "ERROR" ? "Order lines could not be loaded." : "No order lines match this selection."}</EmptyTableRow>}
              </tbody>
            </table></div>
          </section>
        </>
      ) : tab === "allotted" ? (
        <>
          <section className="section-card">
            <div className="section-card-heading">
              <div>
                <h2 className="section-label">Allotted Orders Queue</h2>
                <p className="muted">Choose one action per roll, then process the selected queue rows together.</p>
              </div>
              <button
                className="button button-primary button-small"
                disabled={pending || !Object.values(allottedActions).some((choice) => choice.action)}
                onClick={submitAllottedActions}
                type="button"
              >
                {pending ? "Processing…" : "Process selected actions"}
              </button>
            </div>
            <div className="qr-scan-field-tools section-gap-top">
              <Field label="Filter by order, party, quality, shade, or barcode" span={8}>
                <input
                  autoComplete="off"
                  onChange={(event) => setAllottedSearch(event.currentTarget.value)}
                  placeholder="Search Allotted Orders"
                  value={allottedSearch}
                />
              </Field>
              <QrPhotoInput
                label="Allotted Orders"
                maxNumberOfSymbols={4}
                mode="first"
                onCodes={(codes) => setAllottedSearch(codes[0] ?? "")}
              />
            </div>
            {allottedMessage ? <StatusAlert tone={allottedMessage.tone}>{allottedMessage.text}</StatusAlert> : null}
            <div className="table-wrap"><table className="data-table">
              <caption>Allotted roll actions: ship, prepare Putha labels, un-allot, or reassign</caption>
              <thead><tr><th>Order #</th><th>Party</th><th>Quality</th><th>Shade</th><th>Lot / Taka</th><th>Cut Mtrs</th><th>Barcode</th><th>Current status</th><th>Action</th><th>Reassign Order</th></tr></thead>
              <tbody>
                {visibleAllottedLines.length ? visibleAllottedLines.map((line) => (
                  <AllottedQueueRow
                    choice={allottedActions[line.sheetRow] ?? { action: "", targetOrderId: "" }}
                    key={line.sheetRow}
                    line={line}
                    onChange={(update) => updateAllottedAction(line.sheetRow, update)}
                    pending={pending}
                  />
                )) : <EmptyTableRow columns={10}>{allottedSearch ? "No allotted orders match this search." : "No allotted orders loaded."}</EmptyTableRow>}
              </tbody>
            </table></div>
            <p className="field-hint">Available actions: S (ship), P (Putha label), S,P (ship and label), U (un-allot), or R (reassign).</p>
          </section>

          {puthaStickers.length ? (
            <PuthaStickerPreview
              activeForPrint={printTarget === "PUTHA"}
              stickers={puthaStickers}
              onPrint={() => printDocuments("PUTHA")}
            />
          ) : null}

          <section className="section-card">
            <div className="section-card-heading">
              <div>
                <h2 className="section-label">Pending Dispatch Slip Queue ({data.pendingDispatchCount})</h2>
                <p className="muted">Only Shipped_orders rows marked “X” are eligible for slip generation.</p>
              </div>
              <button
                className="button button-primary button-small"
                disabled={pending || data.pendingDispatchCount === 0}
                onClick={generateDispatchSlips}
                type="button"
              >
                {pending ? "Generating…" : dispatchPartyFilter.trim() ? "Generate filtered slip" : "Generate dispatch slips"}
              </button>
            </div>
            <div className="scanner-dispatch-filter">
              <Field label="Optional Party filter" span={6} hint="The filter is case-insensitive and must match a party name.">
                <input autoComplete="organization" onChange={(event) => setDispatchPartyFilter(event.currentTarget.value)} placeholder="All parties" value={dispatchPartyFilter} />
              </Field>
              <p className="field-hint">Showing {visibleDispatchRows.length} of {data.pendingDispatchCount} pending row(s); preview is capped at 50 rows.</p>
            </div>
            {dispatchMessage ? <StatusAlert tone={dispatchMessage.tone}>{dispatchMessage.text}</StatusAlert> : null}
            <div className="table-wrap"><table className="data-table">
              <caption>Shipped rolls awaiting dispatch slip processing</caption>
              <thead><tr><th>Order #</th><th>Party</th><th>Quality</th><th>Shade</th><th>Lot / Taka</th><th>Mtrs</th><th>Barcode</th><th>Date</th></tr></thead>
              <tbody>
                {visibleDispatchRows.length ? visibleDispatchRows.map((line) => (
                  <tr key={line.sheetRow}>
                    <td>{line.orderId}</td><td>{line.partyName}</td><td>{line.itemCode}</td><td>{line.colour}</td>
                    <td>{line.lotNo} / {line.takaNo}</td><td>{line.actualMtrs.toFixed(2)}</td><td className="mono">{line.barcode}</td><td>{line.date}</td>
                  </tr>
                )) : <EmptyTableRow columns={8}>{data.pendingDispatchCount ? "No preview rows match this party filter." : "No pending dispatch slips."}</EmptyTableRow>}
              </tbody>
            </table></div>
          </section>
          {dispatchSlips.length ? (
            <DispatchSlipPreview
              activeForPrint={printTarget === "DISPATCH"}
              slips={dispatchSlips}
              onPrint={() => printDocuments("DISPATCH")}
            />
          ) : null}
        </>
      ) : (
        <section className="section-card section-gap-top">
          <FloorExceptionsPanel initialData={floorExceptionData} />
        </section>
      )}

      <Modal onClose={() => setCutPrompt(null)} open={cutPrompt !== null} title="Confirm cut length">
        {cutPrompt ? (
          <div className="modal-body">
            <p>{cutPrompt.message}</p>
            {cutPrompt.matches.map((match) => (
              <p className="scanner-confirm-detail" key={`${match.sheetRow}-${match.barcode}`}>
                {match.barcode}: order {match.orderQty}m · available roll {match.rollStock}m
              </p>
            ))}
            {cutPrompt.previewErrors.map((error) => <p className="field-hint" key={error}>{error}</p>)}
            <div className="form-actions">
              <button className="button button-primary" disabled={pending} onClick={() => confirmBlankCut("ORDER_QTY")} type="button">Use Order Qty</button>
              <button className="button button-secondary" disabled={pending} onClick={() => confirmBlankCut("ROLL_STOCK")} type="button">Use Roll Stock</button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal onClose={() => setVariancePrompt(null)} open={variancePrompt !== null} title="Order quantity variance">
        {variancePrompt ? (
          <div className="modal-body">
            <p>{variancePrompt.message}</p>
            <p className="scanner-confirm-detail">
              Order #{variancePrompt.orderId}: {variancePrompt.orderQty}m ordered, {variancePrompt.actualCut}m cut, {variancePrompt.shortage}m remaining.
            </p>
            <div className="form-actions">
              <button className="button button-primary" disabled={pending} onClick={() => resolveVariance("SPLIT")} type="button">Split remainder open</button>
              <button className="button button-secondary" disabled={pending} onClick={() => resolveVariance("FORCE_CLOSE")} type="button">Force close & log variance</button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal onClose={() => setPartialPrompt(null)} open={partialPrompt !== null} title="Partial fulfillment">
        {partialPrompt ? (
          <div className="modal-body">
            <p>{partialPrompt.message}</p>
            <ul className="scanner-partial-orders">
              {partialPrompt.partialOrders.map((order) => (
                <li key={order.orderId}>Order #{order.orderId} · {order.partyName} · {order.staged} staged / {order.open} open</li>
              ))}
            </ul>
            <div className="form-actions">
              <button className="button button-primary" disabled={pending} onClick={() => commitBatch("KEEP_OPEN")} type="button">Keep remaining open</button>
              <button className="button button-secondary" disabled={pending} onClick={() => commitBatch("CANCEL_REMAINING")} type="button">Cancel remaining lines</button>
            </div>
          </div>
        ) : null}
      </Modal>
      <span className="sr-only" aria-live="polite">{pending ? "Scanner action in progress" : ""}</span>
      <span className="sr-only">Signed in as {role}</span>
    </PageFrame>
  );
}

function RollLookupResult({ result }: { result: LookupRollResult }) {
  if (result.status === "ERROR") return <StatusAlert tone="error">{result.message}</StatusAlert>;
  const { roll } = result;
  return (
    <div className="scanner-lookup-result">
      <StatusAlert tone="success">{roll.barcode} · {roll.itemCode} / {roll.colour} · {roll.stock}m in stock</StatusAlert>
      <p>Lot {roll.lotNo} · Taka {roll.takaNo} · Original {roll.origQty}m · {roll.mill}</p>
      <p><strong>Cut log:</strong> {roll.cuts.length ? roll.cuts.join(" · ") : "No recorded cuts"}</p>
      <p><strong>Order references:</strong> {roll.orderRefs.length
        ? roll.orderRefs.map((reference) => `${reference.stage} #${reference.orderId} (${reference.mtrs}m)`).join(" · ")
        : "None"}</p>
    </div>
  );
}

function BatchLookupResult({ result }: { result: LookupRollsBatchResult }) {
  if (result.status === "ERROR") return <StatusAlert tone="error">{result.message}</StatusAlert>;
  const entries = Object.entries(result.results);
  return (
    <div className="scanner-lookup-result">
      {entries.length ? entries.map(([barcode, item]) => (
        <p key={barcode}>
          <strong>{barcode}</strong>: {item.status === "SUCCESS"
            ? `${item.roll.itemCode} / ${item.roll.colour} · ${item.roll.stock}m · ${item.roll.lotNo}/${item.roll.takaNo}`
            : item.message}
        </p>
      )) : <p>No barcodes were entered.</p>}
    </div>
  );
}

function AllottedQueueRow({
  line,
  choice,
  pending,
  onChange,
}: {
  line: AllottedLineItem;
  choice: { action: string; targetOrderId: string };
  pending: boolean;
  onChange: (update: Partial<{ action: string; targetOrderId: string }>) => void;
}) {
  return (
    <tr>
      <td>{line.orderId}</td>
      <td>{line.partyName}</td>
      <td>{line.itemCode}</td>
      <td>{line.colour}</td>
      <td>{line.lotNo} / {line.takaNo}</td>
      <td>{line.actualMtrs.toFixed(2)}</td>
      <td className="mono">{line.barcode}</td>
      <td>{line.action || "—"}</td>
      <td>
        <select
          aria-label={`Action for allotted row ${line.sheetRow}, order ${line.orderId}`}
          disabled={pending}
          onChange={(event) => onChange({ action: event.currentTarget.value })}
          value={choice.action}
        >
          <option value="">No action</option>
          <option value="S">S — Ship</option>
          <option value="P">P — Putha label</option>
          <option value="S,P">S,P — Ship + label</option>
          <option value="U">U — Un-allot</option>
          <option value="R">R — Reassign</option>
        </select>
      </td>
      <td>
        {choice.action === "R" ? (
          <input
            aria-label={`Reassign allotted row ${line.sheetRow} to order ID`}
            autoComplete="off"
            disabled={pending}
            onChange={(event) => onChange({ targetOrderId: event.currentTarget.value })}
            placeholder="Order ID"
            value={choice.targetOrderId}
          />
        ) : "—"}
      </td>
    </tr>
  );
}

function PuthaStickerPreview({
  stickers,
  activeForPrint,
  onPrint,
}: {
  stickers: PuthaSticker[];
  activeForPrint: boolean;
  onPrint: () => void;
}) {
  return (
    <section
      aria-label="Putha packing label preview"
      className="section-card scanner-print-area"
      data-print-active={activeForPrint}
    >
      <div className="section-card-heading scanner-print-controls">
        <h2 className="section-label">Putha Packing Labels ({stickers.length})</h2>
        <button className="button button-primary button-small" onClick={onPrint} type="button">Print labels</button>
      </div>
      <div className="putha-label-grid">
        {stickers.map((sticker, index) => (
          <article className="putha-label" key={`${sticker.orderId}-${sticker.barcode}-${index}`}>
            <header>
              <strong>{sticker.merchantName}</strong>
              <span>{sticker.width}</span>
            </header>
            <h3>{sticker.itemDisplay}</h3>
            <p className="putha-label-type">{sticker.labelType}: <strong>{sticker.shadeDisplay}</strong></p>
            <div className="putha-label-facts">
              <span>Order <strong>{sticker.orderId}</strong></span>
              <span>Party <strong>{sticker.partyName}</strong></span>
              <span>Lot <strong>{sticker.lotNo}</strong></span>
              <span>Taka <strong>{sticker.takaNo}</strong></span>
              <span>Mtrs <strong>{sticker.mtrs.toFixed(2)}</strong></span>
            </div>
            <footer className="mono">{sticker.barcode}</footer>
          </article>
        ))}
      </div>
    </section>
  );
}

function DispatchSlipPreview({
  slips,
  activeForPrint,
  onPrint,
}: {
  slips: DispatchSlip[];
  activeForPrint: boolean;
  onPrint: () => void;
}) {
  return (
    <section
      aria-label="Generated dispatch slip preview"
      className="section-card scanner-print-area"
      data-print-active={activeForPrint}
    >
      <div className="section-card-heading scanner-print-controls">
        <h2 className="section-label">Dispatch Slip Preview ({slips.length})</h2>
        <button className="button button-primary button-small" onClick={onPrint} type="button">Print slips</button>
      </div>
      {slips.map((slip) => (
        <article className="dispatch-slip" key={slip.slipNo}>
          <header className="dispatch-slip-header">
            <div>
              <p className="dispatch-slip-date">{slip.dateUpper}</p>
              <h2>{slip.slipNo}</h2>
            </div>
            <div className="dispatch-slip-party">{slip.partyName}</div>
          </header>
          <div className="dispatch-slip-orders">
            <p><strong>System Orders:</strong> {slip.systemOrders || "—"}</p>
            <p><strong>Client Orders:</strong> {slip.clientOrders || "—"}</p>
          </div>
          <div className="dispatch-slip-totals">
            <div><span>Total Takas</span><strong>{slip.totalTakas}</strong></div>
            <div><span>Total Mtrs</span><strong>{slip.totalMtrs.toFixed(2)}</strong></div>
          </div>
          {Object.entries(slip.qualities).map(([quality, lines]) => (
            <section className="dispatch-slip-quality" key={quality}>
              <h3>{quality}</h3>
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Colour</th><th>Lot / Taka</th><th>Mtrs</th><th>Barcode</th></tr></thead>
                  <tbody>
                    {lines.map((line) => (
                      <tr key={`${line.sheetRow}-${line.barcode}`}>
                        <td>{line.colour}</td>
                        <td>{line.lotNo} / {line.takaNo}</td>
                        <td>{line.mtrs.toFixed(2)}</td>
                        <td className="mono">{line.barcode}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
          <p className="dispatch-slip-print-date">Generated {slip.date}</p>
        </article>
      ))}
    </section>
  );
}
