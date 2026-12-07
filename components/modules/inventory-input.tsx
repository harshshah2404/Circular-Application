"use client";

import { useEffect, useState, useTransition, type FormEvent } from "react";
import ConfirmationPrompt from "@/components/ui/confirmation-prompt";
import {
  DataTable,
  Field,
  ModuleHeader,
  PageFrame,
  StatusAlert,
  TabNav,
} from "@/components/ui/primitives";
import {
  purgeNilAction,
  refreshFinishedGoodsAction,
  submitDirectFinishedGoodsAction,
  submitFinishedGoodsAction,
} from "@/app/actions/finished-goods";
import type {
  FinishedGoodsActionResponse,
  FinishedGoodsBootstrap,
  RecentLotSummary,
  SubmitDirectFGPayload,
  TakaSticker,
} from "@/lib/finished-goods-types";

interface DirectRowState {
  id: number;
  itemCode: string;
  colour: string;
  lotNo: string;
  lengths: string;
}

function splitPreview(value: string): { valid: boolean; total: number; count: number } {
  const groups = value.split("|").map((part) => part.trim()).filter(Boolean);
  const values: number[] = [];
  let valid = groups.length > 0;
  for (const group of groups) {
    const splitAt = group.indexOf(":");
    if (splitAt < 1) {
      valid = false;
      continue;
    }
    const lengths = group.slice(splitAt + 1).split(",").map((item) => item.trim()).filter(Boolean);
    if (!lengths.length) valid = false;
    for (const length of lengths) {
      const meters = Number(length);
      if (!Number.isFinite(meters) || meters < 1 || meters > 250) valid = false;
      values.push(meters);
    }
  }
  return {
    valid: valid && values.length > 0,
    total: values.reduce((sum, meters) => sum + (Number.isFinite(meters) ? meters : 0), 0),
    count: values.length,
  };
}

function directLengthPreview(value: string): { valid: boolean; total: number; count: number } {
  const tokens = value.split(/[\s,;]+/).filter(Boolean);
  const meters = tokens.map(Number);
  return {
    valid: tokens.length > 0 && meters.every((item) => Number.isFinite(item) && item >= 1 && item <= 250),
    total: meters.reduce((sum, item) => sum + (Number.isFinite(item) ? item : 0), 0),
    count: meters.length,
  };
}

function PrintableTakaStickers({ stickers }: { stickers: readonly TakaSticker[] }) {
  return (
    <div className="sticker-print-grid">
      {stickers.map((sticker) => (
        <article className="sticker-card" key={sticker.barcode}>
          <strong>{sticker.itemCode}</strong>
          <span>{sticker.lotNo} · {sticker.takaNo} · {sticker.colour}</span>
          <span>{sticker.mtrs.toFixed(2)} m</span>
          <code>{sticker.barcode}</code>
        </article>
      ))}
    </div>
  );
}

export default function InventoryInput({ initialData }: { initialData: FinishedGoodsBootstrap }) {
  const [bootstrap, setBootstrap] = useState(initialData);
  const [mode, setMode] = useState<"direct" | "milljob">("direct");
  const [rows, setRows] = useState<DirectRowState[]>([
    { id: 1, itemCode: "", colour: "", lotNo: "", lengths: "" },
  ]);
  const [nextRowId, setNextRowId] = useState(2);
  const [splits, setSplits] = useState("");
  const [mill, setMill] = useState("");
  const [billNo, setBillNo] = useState("");
  const [billDate, setBillDate] = useState("");
  const [rate, setRate] = useState("");
  const [selectedRmLotId, setSelectedRmLotId] = useState("");
  const [fgLotNo, setFgLotNo] = useState("");
  const [fgQuality, setFgQuality] = useState("");
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState<FinishedGoodsActionResponse | null>(null);
  const [purgeOpen, setPurgeOpen] = useState(false);
  const [selectedStickers, setSelectedStickers] = useState<string[]>([]);
  const [printing, setPrinting] = useState(false);
  const [busy, startTransition] = useTransition();

  useEffect(() => {
    if (!printing) return;
    const handleAfterPrint = () => setPrinting(false);
    window.addEventListener("afterprint", handleAfterPrint);
    return () => window.removeEventListener("afterprint", handleAfterPrint);
  }, [printing]);

  const selectedJob = bootstrap.openMillJobs.find((job) => job.rmLotId === selectedRmLotId);
  const directSummary = rows.reduce((summary, row) => {
    const preview = directLengthPreview(row.lengths);
    summary.count += preview.count;
    summary.total += preview.total;
    return summary;
  }, { count: 0, total: 0 });

  function updateRow(id: number, field: keyof Omit<DirectRowState, "id">, value: string) {
    setRows((current) => current.map((row) => row.id === id ? { ...row, [field]: value } : row));
  }

  function updateFromResult(response: FinishedGoodsActionResponse) {
    setResult(response);
    setSelectedStickers(response.status === "SUCCESS" ? response.stickers.map((sticker) => sticker.barcode) : []);
    if (response.status === "SUCCESS") {
      setNotice("");
      if (response.openMillJobs) setBootstrap((current) => ({ ...current, openMillJobs: response.openMillJobs ?? current.openMillJobs }));
      if (response.recentLots) setBootstrap((current) => ({ ...current, recentLots: response.recentLots ?? current.recentLots }));
    } else {
      setNotice(response.message);
    }
  }

  async function submitDirect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payload: SubmitDirectFGPayload = {
      mill: mill.trim(),
      billNo: billNo.trim(),
      date: billDate,
      rate: bootstrap.role === "Floor" ? 0 : Number(rate),
      rows: rows.map(({ itemCode, colour, lotNo, lengths }) => ({ itemCode, colour, lotNo, lengths })),
    };
    startTransition(async () => {
      try {
        updateFromResult(await submitDirectFinishedGoodsAction(payload));
      } catch {
        setNotice("Direct Inward could not be submitted. Check your access and the Sheets connection, then refresh.");
      }
    });
  }

  async function submitJobReceipt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      try {
        updateFromResult(await submitFinishedGoodsAction({
          rmLotId: selectedRmLotId,
          fgLotNo: fgLotNo.trim(),
          billNo: billNo.trim(),
          date: billDate,
          mill: selectedJob?.mill,
          fgQuality,
          splits,
        }));
      } catch {
        setNotice("Mill Job Receipt could not be submitted. Check your access and the Sheets connection, then refresh.");
      }
    });
  }

  function refreshData() {
    startTransition(async () => {
      try {
        const fresh = await refreshFinishedGoodsAction();
        setBootstrap(fresh);
        setNotice(fresh.status === "ERROR" ? fresh.message ?? "Finished Goods data could not be refreshed." : "Finished Goods data refreshed.");
      } catch {
        setNotice("Finished Goods data could not be refreshed. Check your access and the Sheets connection.");
      }
    });
  }

  function confirmPurge() {
    setPurgeOpen(false);
    startTransition(async () => {
      try {
        const response = await purgeNilAction();
        setNotice(response.message);
        setResult(null);
        if (response.status === "SUCCESS") {
          const fresh = await refreshFinishedGoodsAction();
          if (fresh.status === "SUCCESS") setBootstrap(fresh);
        }
      } catch {
        setNotice("Depleted inventory could not be purged. Refresh and retry.");
      }
    });
  }

  function toggleSticker(barcode: string) {
    setSelectedStickers((current) => current.includes(barcode)
      ? current.filter((value) => value !== barcode)
      : [...current, barcode]);
  }

  function printSelected() {
    setPrinting(true);
    window.requestAnimationFrame(() => window.print());
  }

  const printableStickers = result?.status === "SUCCESS"
    ? result.stickers.filter((sticker) => selectedStickers.includes(sticker.barcode))
    : [];
  const splitStats = splitPreview(splits);

  return (
    <PageFrame>
      <ModuleHeader
        title="Finished Goods Inward"
        subtitle="Receive mill-job goods or log direct inward rolls, print Taka stickers, and review recent active lots."
        actions={
          <>
            <button className="button button-secondary button-small" disabled={busy} onClick={refreshData} type="button">Refresh data</button>
            <button className="button button-danger button-small" disabled={busy} onClick={() => setPurgeOpen(true)} type="button">Purge Nil (≤0m)</button>
          </>
        }
      />
      {bootstrap.status === "ERROR" ? <StatusAlert tone="warning">{bootstrap.message}</StatusAlert> : null}
      {notice ? <StatusAlert tone={result?.status === "ERROR" || notice.toLowerCase().includes("could not") || notice.toLowerCase().includes("failed") ? "error" : "info"}>{notice}</StatusAlert> : null}
      <TabNav
        activeId={mode}
        items={[{ id: "direct", label: "Direct Inward (Table)" }, { id: "milljob", label: "Mill Job Settlement" }]}
        label="Finished Goods inward mode"
        onChange={(id) => {
          setMode(id as "direct" | "milljob");
          setNotice("");
          setResult(null);
        }}
      />

      {mode === "direct" ? (
        <form className="section-card section-gap-top" onSubmit={submitDirect}>
          <h2 className="section-label">Direct Inward Invoice</h2>
          <div className="field-grid">
            <Field label="Mill / Supplier Name" span={4}>
              <input autoComplete="organization" list="finished-goods-mills" onChange={(event) => setMill(event.currentTarget.value)} value={mill} />
            </Field>
            <datalist id="finished-goods-mills">{bootstrap.mills.map((name) => <option key={name} value={name} />)}</datalist>
            <Field label="Invoice / Bill No" span={3}>
              <input autoComplete="off" onChange={(event) => setBillNo(event.currentTarget.value)} value={billNo} />
            </Field>
            <Field label="Bill / Invoice Date" span={3}>
              <input onChange={(event) => setBillDate(event.currentTarget.value)} type="date" value={billDate} />
            </Field>
            {bootstrap.role !== "Floor" ? (
              <Field label="Purchase Rate" span={2}>
                <input min="0" onChange={(event) => setRate(event.currentTarget.value)} step="0.01" type="number" value={rate} />
              </Field>
            ) : null}
          </div>
          <div className="section-card-heading section-gap-top">
            <h2 className="section-label">Roll Entries (Quality · Colour · Lot · Lengths)</h2>
            <button className="button button-secondary button-small" onClick={() => {
              setRows((current) => [...current, { id: nextRowId, itemCode: "", colour: "", lotNo: "", lengths: "" }]);
              setNextRowId((current) => current + 1);
            }} type="button">+ Add Row</button>
          </div>
          <datalist id="finished-goods-qualities">{bootstrap.qualities.map((quality) => <option key={quality} value={quality} />)}</datalist>
          {rows.map((row) => {
            const preview = directLengthPreview(row.lengths);
            return (
              <div className="inline-row" key={row.id}>
                <label className="field"><span className="field-label">Quality / Item Code</span><input list="finished-goods-qualities" onChange={(event) => updateRow(row.id, "itemCode", event.currentTarget.value)} value={row.itemCode} /></label>
                <label className="field"><span className="field-label">Colour / Shade</span><input onChange={(event) => updateRow(row.id, "colour", event.currentTarget.value)} value={row.colour} /></label>
                <label className="field"><span className="field-label">Lot No</span><input autoComplete="off" onChange={(event) => updateRow(row.id, "lotNo", event.currentTarget.value)} value={row.lotNo} /></label>
                <label className="field"><span className="field-label">Lengths (Mtrs)</span><input onChange={(event) => updateRow(row.id, "lengths", event.currentTarget.value)} placeholder="78.55, 80.03" value={row.lengths} /></label>
                <div className="field">
                  <span className="field-label">Takas / Total</span>
                  <span className="mono muted">{preview.count} / {preview.total.toFixed(2)}m</span>
                  {rows.length > 1 ? <button aria-label="Remove row" className="button button-danger button-small" onClick={() => setRows((current) => current.filter((entry) => entry.id !== row.id))} type="button">Remove</button> : null}
                </div>
              </div>
            );
          })}
          <div className="form-actions form-actions-between">
            <span className="muted mono">{rows.length} rows · {directSummary.count} takas · {directSummary.total.toFixed(2)} total mtrs</span>
            <button className="button button-primary" disabled={busy} type="submit">{busy ? "Saving…" : "Save direct inward & generate stickers"}</button>
          </div>
        </form>
      ) : (
        <form className="section-card section-gap-top" onSubmit={submitJobReceipt}>
          <h2 className="section-label">Mill Job Receipt (shrinkage and landed cost calculated on server)</h2>
          <div className="field-grid">
            <Field label="Bill / Receipt Date" span={3}><input onChange={(event) => setBillDate(event.currentTarget.value)} type="date" value={billDate} /></Field>
            <Field label="Pending Mill Job (RM Lot)" span={5}>
              <select onChange={(event) => {
                const job = bootstrap.openMillJobs.find((entry) => entry.rmLotId === event.currentTarget.value);
                setSelectedRmLotId(event.currentTarget.value);
                setFgLotNo(job?.fgLotNo ?? "");
                setFgQuality(job?.fgQuality ?? "");
              }} value={selectedRmLotId}>
                <option value="">Select pending mill job</option>
                {bootstrap.openMillJobs.map((job) => (
                  <option key={job.rmLotId} value={job.rmLotId}>
                    {job.rmLotId} · {job.mill} · {job.greigeMtrs.toFixed(2)}m{job.fgLotNo ? ` · ${job.fgLotNo}` : ""}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Mill Bill / Challan No" span={4}><input autoComplete="off" onChange={(event) => setBillNo(event.currentTarget.value)} value={billNo} /></Field>
            <Field label="Finished Quality (Item Code)" span={4}><input list="finished-goods-qualities" onChange={(event) => setFgQuality(event.currentTarget.value)} value={fgQuality} /></Field>
            <Field label="Assigned FG Lot No" span={4}><input autoComplete="off" onChange={(event) => setFgLotNo(event.currentTarget.value)} value={fgLotNo} /></Field>
            <Field label="Mill" span={4}><input readOnly value={selectedJob?.mill ?? ""} /></Field>
            <Field label="Greige Issued (Mtrs)" span={4}><input readOnly value={selectedJob ? selectedJob.greigeMtrs.toFixed(2) : ""} /></Field>
            <Field label="Multi-Shade Taka Meter Splits" span={12} hint="Format: C115: 78.55, 80.03 | C116: 60, 55.5. Each taka must be 1–250m.">
              <textarea onChange={(event) => setSplits(event.currentTarget.value)} placeholder="C115: 78.55, 80.03 | C116: 62.00, 58.50" value={splits} />
            </Field>
            <div className="field field-span-12">
              <div aria-live="polite" className={splitStats.valid ? "notice" : splits.trim() ? "notice notice-warning" : "muted"}>
                {splitStats.valid
                  ? `${splitStats.count} Takas · ${splitStats.total.toFixed(2)} total mtrs`
                  : splits.trim()
                    ? "Use Shade: 78.55, 80.03 | Shade: 60, 55.5. Each taka must be 1–250 mtrs."
                    : "Enter shade-wise taka lengths to preview totals."}
              </div>
            </div>
          </div>
          <div className="form-actions"><button className="button button-primary" disabled={busy} type="submit">{busy ? "Saving…" : "Inward FG takas & settle mill job"}</button></div>
        </form>
      )}

      {result?.status === "SUCCESS" ? (
        <section className="section-card">
          <h2 className="section-label">Receipt Summary</h2>
          <StatusAlert tone="success">{result.message}</StatusAlert>
          {result.shrinkagePct !== undefined ? (
            <p className="muted">
              {result.jobClosed ? "Mill job closed" : `Pending with mill: ${result.retainedPendingMtrs?.toFixed(2) ?? "0.00"}m`}
              {bootstrap.role !== "Floor" && result.landedCost !== undefined ? ` · Shrinkage ${result.shrinkagePct.toFixed(2)}% · Landed cost ₹${result.landedCost.toFixed(2)}/m` : ""}
              {bootstrap.role === "Floor" && result.shrinkagePct !== undefined ? ` · Shrinkage ${result.shrinkagePct.toFixed(2)}%` : ""}
            </p>
          ) : null}
          <div className="form-actions">
            <button className="button button-secondary button-small" onClick={() => setSelectedStickers(result.stickers.map((sticker) => sticker.barcode))} type="button">Select all</button>
            <button className="button button-secondary button-small" onClick={() => setSelectedStickers([])} type="button">Select none</button>
            <button className="button button-primary button-small" disabled={!printableStickers.length} onClick={printSelected} type="button">Print selected ({printableStickers.length})</button>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <caption>Generated Taka stickers</caption>
              <thead><tr><th scope="col">Print</th><th scope="col">Barcode</th><th scope="col">Quality</th><th scope="col">Lot</th><th scope="col">Taka</th><th scope="col">Colour</th><th scope="col">Meters</th></tr></thead>
              <tbody>{result.stickers.map((sticker) => (
                <tr key={sticker.barcode}>
                  <td><input aria-label={`Select ${sticker.barcode} for printing`} checked={selectedStickers.includes(sticker.barcode)} onChange={() => toggleSticker(sticker.barcode)} type="checkbox" /></td>
                  <td className="mono">{sticker.barcode}</td><td>{sticker.itemCode}</td><td>{sticker.lotNo}</td><td>{sticker.takaNo}</td><td>{sticker.colour}</td><td>{sticker.mtrs.toFixed(2)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="sticker-print-area" data-print-active={printing ? "true" : "false"}>
            <PrintableTakaStickers stickers={printableStickers} />
          </div>
        </section>
      ) : null}

      <section className="section-card">
        <h2 className="section-label">Recent Active Lots</h2>
        <DataTable<RecentLotSummary>
          caption="Up to 45 latest active lots"
          columns={[
            { key: "lot", title: "Lot No", render: (lot) => lot.lotNo },
            { key: "quality", title: "Quality", render: (lot) => lot.itemCode },
            { key: "mill", title: "Mill", render: (lot) => lot.mill },
            { key: "bill", title: "Bill No", render: (lot) => lot.billNo },
            { key: "takas", title: "Takas", render: (lot) => lot.takaCount },
            { key: "meters", title: "Active Meters", render: (lot) => `${lot.totalMtrs.toFixed(2)}m` },
          ]}
          emptyState="No active inventory lots were found."
          rowKey={(lot) => lot.lotNo}
          rows={bootstrap.recentLots}
        />
      </section>
      <ConfirmationPrompt
        confirmLabel="Purge depleted rows"
        message="Delete every Inventory_Tracker row with stock at or below 0.001m? This cannot be undone."
        onCancel={() => setPurgeOpen(false)}
        onConfirm={confirmPurge}
        open={purgeOpen}
        title="Confirm Purge Nil"
      />
    </PageFrame>
  );
}
