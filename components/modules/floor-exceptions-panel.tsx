"use client";

import { useState, useTransition, type FormEvent } from "react";
import {
  processFentAction,
  refreshFloorExceptionDataAction,
  sendToRefinishAction,
  submitCustomerReturnAction,
} from "@/app/actions/floor-exceptions";
import { lookupRollAction } from "@/app/actions/scanner";
import TakaStickerPrinter from "@/components/modules/taka-sticker-printer";
import QrPhotoInput from "@/components/ui/qr-photo-input";
import { Field, SectionCard, StatusAlert, TabNav } from "@/components/ui/primitives";
import type { LookupRollResult } from "@/lib/scanner-types";
import type {
  CustomerReturnPayload,
  FloorExceptionBootstrap,
  FloorExceptionResult,
  FentMode,
  ProcessFentPayload,
  SendToRefinishPayload,
  TakaSticker,
} from "@/lib/floor-exceptions-types";

const exceptionTabs = [
  { id: "fent", label: "Fent / Scrap" },
  { id: "refinish", label: "Send to Re-Finish" },
  { id: "return", label: "Customer Return" },
];

function StickerPreview({ stickers }: { stickers: readonly TakaSticker[] }) {
  if (!stickers.length) return null;
  return (
    <SectionCard title={`Generated Taka Stickers (${stickers.length})`}>
      <div className="form-actions">
        <TakaStickerPrinter stickers={stickers} />
      </div>
      <StickerCards stickers={stickers} />
    </SectionCard>
  );
}

function StickerCards({ stickers }: { stickers: readonly TakaSticker[] }) {
  return (
    <div className="sticker-print-grid">
      {stickers.map((sticker, index) => (
        <article className="sticker-card" key={`${sticker.barcode}-${index}`}>
          <strong>{sticker.itemCode}</strong>
          <span>{sticker.lotNo} · {sticker.takaNo} · {sticker.colour}</span>
          <span>{sticker.mtrs.toFixed(2)} m</span>
          <code>{sticker.barcode}</code>
        </article>
      ))}
    </div>
  );
}

function RollPreview({ result }: { result: LookupRollResult | null }) {
  if (!result) return null;
  if (result.status === "ERROR") return <StatusAlert tone="error">{result.message}</StatusAlert>;
  const { roll } = result;
  return (
    <StatusAlert tone="info">
      <strong>{roll.barcode}</strong> · {roll.itemCode} / {roll.colour} · {roll.stock}m available · Lot {roll.lotNo} / {roll.takaNo} · {roll.mill}
    </StatusAlert>
  );
}

export default function FloorExceptionsPanel({
  initialData,
}: {
  initialData: FloorExceptionBootstrap;
}) {
  const [bootstrap, setBootstrap] = useState(initialData);
  const [tab, setTab] = useState("fent");
  const [barcode, setBarcode] = useState("");
  const [mode, setMode] = useState<FentMode>("END");
  const [fentMtrs, setFentMtrs] = useState("");
  const [goodPieces, setGoodPieces] = useState("");
  const [rfMill, setRfMill] = useState("");
  const [rfMtrs, setRfMtrs] = useState("");
  const [partyName, setPartyName] = useState("");
  const [itemCode, setItemCode] = useState("");
  const [colour, setColour] = useState("");
  const [returnMtrs, setReturnMtrs] = useState("");
  const [reason, setReason] = useState("");
  const [lotNo, setLotNo] = useState("");
  const [lookup, setLookup] = useState<LookupRollResult | null>(null);
  const [lookupPending, setLookupPending] = useState(false);
  const [result, setResult] = useState<FloorExceptionResult | null>(null);
  const [refreshMessage, setRefreshMessage] = useState("");
  const [busy, startTransition] = useTransition();

  const stickers = result?.status === "SUCCESS" ? result.stickers ?? [] : [];

  function showResult(next: FloorExceptionResult) {
    setResult(next);
  }

  async function loadRollLookup(code: string) {
    setLookupPending(true);
    try {
      setLookup(await lookupRollAction(code));
    } catch {
      setLookup({ status: "ERROR", message: "Roll lookup failed. Check your access and the Sheets connection, then retry." });
    } finally {
      setLookupPending(false);
    }
  }

  function lookupBarcode() {
    void loadRollLookup(barcode);
  }

  function scanExceptionBarcode(codes: string[]) {
    const code = codes[0];
    if (!code) return;
    setBarcode(code);
    setLookup(null);
    void loadRollLookup(code);
  }

  function submitFent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payload: ProcessFentPayload = {
      barcode: barcode.trim(),
      mode,
      ...(mode === "END" ? { fentMtrs: Number(fentMtrs) } : {}),
      ...(mode === "MIDDLE" ? { goodPieces } : {}),
    };
    startTransition(async () => {
      try {
        showResult(await processFentAction(payload));
      } catch {
        showResult({ status: "ERROR", message: "Fent processing failed. Check your access and the Sheets connection, then retry.", stickers: [] });
      }
    });
  }

  function submitRefinish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payload: SendToRefinishPayload = {
      barcode: barcode.trim(),
      ...(rfMill.trim() ? { rfMill: rfMill.trim() } : {}),
      ...(rfMtrs.trim() ? { rfMtrs: Number(rfMtrs) } : {}),
    };
    startTransition(async () => {
      try {
        showResult(await sendToRefinishAction(payload));
      } catch {
        showResult({ status: "ERROR", message: "Re-Finish transfer failed. Check your access and the Sheets connection, then retry.", stickers: [] });
      }
    });
  }

  function submitReturn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payload: CustomerReturnPayload = {
      partyName,
      itemCode,
      colour,
      mtrs: Number(returnMtrs),
      ...(reason.trim() ? { reason: reason.trim() } : {}),
      ...(lotNo.trim() ? { lotNo: lotNo.trim() } : {}),
    };
    startTransition(async () => {
      try {
        showResult(await submitCustomerReturnAction(payload));
      } catch {
        showResult({ status: "ERROR", message: "Customer Return failed. Check your access and the Sheets connection, then retry.", stickers: [] });
      }
    });
  }

  function refreshData() {
    startTransition(async () => {
      try {
        const fresh = await refreshFloorExceptionDataAction();
        setBootstrap(fresh);
        setRefreshMessage(fresh.status === "SUCCESS" ? "Reference lists refreshed." : fresh.message ?? "Reference lists could not be refreshed.");
        setResult(null);
      } catch {
        const failure: FloorExceptionBootstrap = {
          status: "ERROR",
          message: "Floor Exceptions lists could not be refreshed. Check your access and the Sheets connection.",
          mills: [],
          qualities: [],
          parties: [],
        };
        setBootstrap(failure);
        setRefreshMessage(failure.message ?? "");
      }
    });
  }

  function updateTab(nextTab: string) {
    setTab(nextTab);
    setResult(null);
    setLookup(null);
  }

  const middlePieces = goodPieces.split(",").map((piece) => Number.parseFloat(piece.trim()))
    .filter((piece) => Number.isFinite(piece) && piece > 0)
    .sort((first, second) => second - first);

  return (
    <div className="floor-exceptions">
      <div className="section-card-heading">
        <div>
          <h2 className="section-label">Fent / RF / Returns</h2>
          <p className="muted">Log floor scrap, transfer rolls to re-finish, or receive customer returns.</p>
        </div>
        <button className="button button-secondary button-small" disabled={busy} onClick={refreshData} type="button">
          {busy ? "Refreshing…" : "Refresh lists"}
        </button>
      </div>
      {bootstrap.status === "ERROR" ? <StatusAlert tone="warning">{bootstrap.message}</StatusAlert> : null}
      {refreshMessage ? <StatusAlert tone={bootstrap.status === "ERROR" ? "error" : "info"}>{refreshMessage}</StatusAlert> : null}
      <TabNav activeId={tab} items={exceptionTabs} label="Floor exception workflow" onChange={updateTab} />

      {tab === "fent" ? (
        <SectionCard title="Fent / Scrap">
          <form onSubmit={submitFent}>
            <div className="field-grid">
              <Field label="Roll barcode *" span={6}>
                <div className="qr-scan-field-tools">
                  <input autoComplete="off" className="mono" onChange={(event) => {
                    setBarcode(event.currentTarget.value);
                    setLookup(null);
                  }} placeholder="Scan or enter roll barcode" required value={barcode} />
                  <QrPhotoInput label="floor exception" maxNumberOfSymbols={4} mode="first" onCodes={scanExceptionBarcode} />
                </div>
              </Field>
              <div className="field field-span-2">
                <span className="field-label">Roll lookup</span>
                <button className="button button-secondary button-small" disabled={busy || lookupPending || !barcode.trim()} onClick={lookupBarcode} type="button">
                  {lookupPending ? "Loading…" : "Preview roll"}
                </button>
              </div>
              <Field label="Fent mode *" span={4}>
                <select onChange={(event) => setMode(event.currentTarget.value as FentMode)} value={mode}>
                  <option value="FULL">FULL — scrap full roll</option>
                  <option value="END">END — remove end length</option>
                  <option value="MIDDLE">MIDDLE — split good pieces</option>
                </select>
              </Field>
              {mode === "END" ? (
                <Field label="Fent length (m) *" span={4} hint="Any remaining balance up to 3m is swept into Fent.">
                  <input min="0.01" onChange={(event) => setFentMtrs(event.currentTarget.value)} required step="0.01" type="number" value={fentMtrs} />
                </Field>
              ) : null}
              {mode === "MIDDLE" ? (
                <Field label="Good piece lengths (m) *" span={8} hint="Enter at least 2 comma-separated positive lengths. Longest retains the original Taka number.">
                  <input onChange={(event) => setGoodPieces(event.currentTarget.value)} placeholder="42.5, 28.0" required value={goodPieces} />
                </Field>
              ) : null}
            </div>
            <RollPreview result={lookup} />
            {mode === "MIDDLE" && middlePieces.length ? (
              <p className="field-hint">Longest-piece-first order: {middlePieces.map((piece) => `${piece}m`).join(" · ")}</p>
            ) : null}
            <div className="form-actions">
              <button className="button button-primary" disabled={busy || lookupPending || !barcode.trim()} type="submit">{busy ? "Processing…" : "Process Fent"}</button>
            </div>
          </form>
        </SectionCard>
      ) : tab === "refinish" ? (
        <SectionCard title="Send to Re-Finish">
          <form onSubmit={submitRefinish}>
            <div className="field-grid">
              <Field label="Roll barcode *" span={6}>
                <div className="qr-scan-field-tools">
                  <input autoComplete="off" className="mono" onChange={(event) => {
                    setBarcode(event.currentTarget.value);
                    setLookup(null);
                  }} placeholder="Scan or enter roll barcode" required value={barcode} />
                  <QrPhotoInput label="floor exception" maxNumberOfSymbols={4} mode="first" onCodes={scanExceptionBarcode} />
                </div>
              </Field>
              <div className="field field-span-2">
                <span className="field-label">Roll lookup</span>
                <button className="button button-secondary button-small" disabled={busy || lookupPending || !barcode.trim()} onClick={lookupBarcode} type="button">
                  {lookupPending ? "Loading…" : "Preview roll"}
                </button>
              </div>
              <Field label="Re-Finish mill" span={4} hint="Leave blank to use the current roll mill.">
                <>
                  <input list="floor-exception-mills" onChange={(event) => setRfMill(event.currentTarget.value)} placeholder="Current roll mill" value={rfMill} />
                  <datalist id="floor-exception-mills">
                    {bootstrap.mills.map((mill) => <option key={mill} value={mill} />)}
                  </datalist>
                </>
              </Field>
              <Field label="Meters to re-finish" span={4} hint="Leave blank to transfer the full available stock.">
                <input min="0.01" onChange={(event) => setRfMtrs(event.currentTarget.value)} step="0.01" type="number" value={rfMtrs} />
              </Field>
            </div>
            <RollPreview result={lookup} />
            <div className="form-actions">
              <button className="button button-primary" disabled={busy || lookupPending || !barcode.trim()} type="submit">{busy ? "Transferring…" : "Send to RF"}</button>
            </div>
          </form>
        </SectionCard>
      ) : (
        <SectionCard title="Customer Return">
          <form onSubmit={submitReturn}>
            <div className="field-grid">
              <Field label="Party *" span={6}>
                <select onChange={(event) => setPartyName(event.currentTarget.value)} required value={partyName}>
                  <option value="">Select a party</option>
                  {bootstrap.parties.map((party) => <option key={party} value={party}>{party}</option>)}
                </select>
              </Field>
              <Field label="Quality *" span={6}>
                <select onChange={(event) => setItemCode(event.currentTarget.value)} required value={itemCode}>
                  <option value="">Select a quality</option>
                  {bootstrap.qualities.map((quality) => <option key={quality} value={quality}>{quality}</option>)}
                </select>
              </Field>
              <Field label="Shade / Colour code *" span={4}>
                <input onChange={(event) => setColour(event.currentTarget.value)} placeholder="e.g. C31 or 31" required value={colour} />
              </Field>
              <Field label="Returned length (m) *" span={4}>
                <input min="0.01" onChange={(event) => setReturnMtrs(event.currentTarget.value)} required step="0.01" type="number" value={returnMtrs} />
              </Field>
              <Field label="Reason" span={4}>
                <input onChange={(event) => setReason(event.currentTarget.value)} placeholder="Optional" value={reason} />
              </Field>
              <Field label="Optional Lot No" span={4} hint="Leave blank to generate a lot from the quality and colour.">
                <input onChange={(event) => setLotNo(event.currentTarget.value)} placeholder="Auto-generated" value={lotNo} />
              </Field>
            </div>
            <div className="form-actions">
              <button className="button button-primary" disabled={busy || !bootstrap.qualities.length || !bootstrap.parties.length} type="submit">
                {busy ? "Submitting…" : "Submit Customer Return"}
              </button>
            </div>
          </form>
        </SectionCard>
      )}

      {result ? (
        <StatusAlert tone={result.status === "SUCCESS" ? "success" : "error"}>{result.message}</StatusAlert>
      ) : null}
      <StickerPreview stickers={stickers} />
      <span className="sr-only" aria-live="polite">{busy ? "Floor exception action in progress" : ""}</span>
    </div>
  );
}
