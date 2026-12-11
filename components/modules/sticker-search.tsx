"use client";

import { useEffect, useState, useTransition, type FormEvent } from "react";
import {
  searchStickersAction,
} from "@/app/actions/finished-goods";
import TakaStickerPrinter from "@/components/modules/taka-sticker-printer";
import QrPhotoInput from "@/components/ui/qr-photo-input";
import { Field, ModuleHeader, PageFrame, StatusAlert, TabNav } from "@/components/ui/primitives";
import type {
  PuthaSticker,
  RecentLotSummary,
  SearchStickersPayload,
  StickerSearchResponse,
  TakaSticker,
} from "@/lib/finished-goods-types";

type Sticker = TakaSticker | PuthaSticker;

function isPuthaSticker(sticker: Sticker): sticker is PuthaSticker {
  return "orderId" in sticker;
}

function StickerPrintList({ stickers }: { stickers: readonly Sticker[] }) {
  return (
    <div className="sticker-print-grid">
      {stickers.map((sticker, index) => (
        <article className="sticker-card" key={`${sticker.barcode}-${index}`}>
          <strong>{isPuthaSticker(sticker) ? sticker.merchantName : sticker.itemCode}</strong>
          {isPuthaSticker(sticker) ? (
            <>
              <span>{sticker.itemDisplay} · {sticker.width}</span>
              <span>{sticker.labelType}: {sticker.shadeDisplay}</span>
              <span>{sticker.orderId} · {sticker.partyName}</span>
            </>
          ) : (
            <span>{sticker.lotNo} · {sticker.takaNo} · {sticker.colour}</span>
          )}
          <span>{sticker.mtrs.toFixed(2)} m</span>
          <code>{sticker.barcode}</code>
        </article>
      ))}
    </div>
  );
}

export default function StickerSearch({ recentLots }: { recentLots: RecentLotSummary[] }) {
  const [mode, setMode] = useState<SearchStickersPayload["mode"]>("TAKA");
  const [query, setQuery] = useState("");
  const [includeZero, setIncludeZero] = useState(false);
  const [response, setResponse] = useState<StickerSearchResponse | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [printing, setPrinting] = useState(false);
  const [busy, startTransition] = useTransition();
  const stickers: Sticker[] = response?.status === "SUCCESS"
    ? response.mode === "TAKA" ? response.stickers : response.puthaStickers
    : [];
  const selectedTakaStickers = response?.status === "SUCCESS" && response.mode === "TAKA"
    ? response.stickers.filter((sticker) => selected.includes(sticker.barcode))
    : [];
  const selectedPuthaStickers = response?.status === "SUCCESS" && response.mode === "PUTHA"
    ? response.puthaStickers.filter((sticker) => selected.includes(sticker.barcode))
    : [];

  useEffect(() => {
    if (!printing) return;
    const handleAfterPrint = () => setPrinting(false);
    window.addEventListener("afterprint", handleAfterPrint);
    return () => window.removeEventListener("afterprint", handleAfterPrint);
  }, [printing]);

  function searchFor(searchQuery: string) {
    startTransition(async () => {
      try {
        const result = await searchStickersAction({ query: searchQuery, mode, includeZero });
        setResponse(result);
        setSelected(result.status === "SUCCESS"
          ? (result.mode === "TAKA" ? result.stickers : result.puthaStickers).map((sticker) => sticker.barcode)
          : []);
      } catch {
        setResponse({ status: "ERROR", message: "Sticker search failed. Check your access and the Sheets connection, then retry." });
        setSelected([]);
      }
    });
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    searchFor(query);
  }

  function scanStickerQuery(codes: string[]) {
    const code = codes[0];
    if (!code) return;
    setQuery(code);
    searchFor(code);
  }

  function printSelected() {
    setPrinting(true);
    window.requestAnimationFrame(() => window.print());
  }

  function toggleSelected(barcode: string) {
    setSelected((current) => current.includes(barcode)
      ? current.filter((value) => value !== barcode)
      : [...current, barcode]);
  }

  return (
    <PageFrame>
      <ModuleHeader
        title="Sticker Search & Reprint"
        subtitle="Search and print current Taka roll labels or Putha packing labels from allotted and shipped rolls."
      />
      <TabNav
        activeId={mode}
        items={[{ id: "TAKA", label: "Taka Roll Stickers" }, { id: "PUTHA", label: "Putha Packing Stickers" }]}
        label="Sticker type"
        onChange={(id) => {
          setMode(id as SearchStickersPayload["mode"]);
          setResponse(null);
          setSelected([]);
        }}
      />
      <form className="section-card section-gap-top" onSubmit={submitSearch}>
        <div className="field-grid align-end">
          {mode === "TAKA" ? (
            <Field label="Quick Select Recent Lot" span={4}>
              <select onChange={(event) => setQuery(event.currentTarget.value)} value={recentLots.some((lot) => lot.lotNo === query) ? query : ""}>
                <option value="">Choose a recent active lot</option>
                {recentLots.map((lot) => <option key={lot.lotNo} value={lot.lotNo}>{lot.lotNo} · {lot.itemCode} · {lot.totalMtrs.toFixed(2)}m</option>)}
              </select>
            </Field>
          ) : null}
          <Field label={mode === "TAKA" ? "Search by lot, bill, barcode or item code" : "Search by order ID, party or barcode"} span={mode === "TAKA" ? 5 : 8}>
            <div className="qr-scan-field-tools">
              <input
                autoComplete="off"
                className="mono"
                onChange={(event) => setQuery(event.currentTarget.value)}
                placeholder={mode === "TAKA" ? "e.g. L02799, bill number or barcode" : "Order number or party"}
                value={query}
              />
              <QrPhotoInput label="sticker search" maxNumberOfSymbols={4} mode="first" onCodes={scanStickerQuery} />
            </div>
          </Field>
          <div className="field field-span-3">
            <span className="field-label">Search</span>
            <button className="button button-primary" disabled={busy || !query.trim()} type="submit">{busy ? "Searching…" : "Fetch stickers"}</button>
          </div>
          {mode === "TAKA" ? (
            <label className="checkbox-field field-span-12">
              <input checked={includeZero} onChange={(event) => setIncludeZero(event.currentTarget.checked)} type="checkbox" />
              Include depleted rolls (zero stock)
            </label>
          ) : null}
        </div>
      </form>

      <section aria-live="polite" className="section-card">
        <div className="section-card-heading">
          <h2 className="section-label">Sticker Results</h2>
          {response?.status === "SUCCESS" ? <span className="tag">{stickers.length} found</span> : null}
        </div>
        {response ? (
          <StatusAlert tone={response.status === "ERROR" ? "warning" : "success"}>{response.message}</StatusAlert>
        ) : (
          <StatusAlert>Enter a search term to find sticker records.</StatusAlert>
        )}
        {stickers.length ? (
          <>
            <div className="form-actions">
              <button className="button button-secondary" onClick={() => setSelected(stickers.map((sticker) => sticker.barcode))} type="button">Select all</button>
              <button className="button button-secondary" onClick={() => setSelected([])} type="button">Select none</button>
              {response?.status === "SUCCESS" && response.mode === "TAKA"
                ? <TakaStickerPrinter stickers={selectedTakaStickers} />
                : <button className="button button-primary" disabled={!selectedPuthaStickers.length} onClick={printSelected} type="button">Print selected ({selectedPuthaStickers.length})</button>}
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <caption>{mode === "TAKA" ? "Taka roll stickers" : "Putha packing stickers"}</caption>
                <thead>
                  <tr>
                    <th scope="col">Print</th>
                    {mode === "TAKA"
                      ? <><th scope="col">Barcode</th><th scope="col">Quality</th><th scope="col">Lot</th><th scope="col">Taka</th><th scope="col">Colour</th><th scope="col">Meters</th><th scope="col">Mill / Bill</th></>
                      : <><th scope="col">Barcode</th><th scope="col">Order</th><th scope="col">Party</th><th scope="col">Merchant / Item</th><th scope="col">Label Type</th><th scope="col">Colour</th><th scope="col">Lot / Taka</th><th scope="col">Meters</th></>}
                  </tr>
                </thead>
                <tbody>
                  {stickers.map((sticker, index) => (
                    <tr key={`${sticker.barcode}-${index}`}>
                      <td><input aria-label={`Select ${sticker.barcode} for printing`} checked={selected.includes(sticker.barcode)} onChange={() => toggleSelected(sticker.barcode)} type="checkbox" /></td>
                      {isPuthaSticker(sticker) ? (
                        <>
                          <td className="mono">{sticker.barcode}</td><td>{sticker.orderId}</td><td>{sticker.partyName}</td><td>{sticker.merchantName} · {sticker.itemDisplay} ({sticker.width})</td><td>{sticker.labelType}: {sticker.shadeDisplay}</td><td>{sticker.colour}</td><td>{sticker.lotNo} / {sticker.takaNo}</td><td>{sticker.mtrs.toFixed(2)}</td>
                        </>
                      ) : (
                        <>
                          <td className="mono">{sticker.barcode}</td><td>{sticker.itemCode}</td><td>{sticker.lotNo}</td><td>{sticker.takaNo}</td><td>{sticker.colour}</td><td>{sticker.mtrs.toFixed(2)}</td><td>{sticker.mill} / {sticker.billNo}</td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {response?.status === "SUCCESS" && response.mode === "PUTHA"
              ? <div className="sticker-print-area" data-print-active={printing ? "true" : "false"}>
                  <StickerPrintList stickers={selectedPuthaStickers} />
                </div>
              : null}
          </>
        ) : response?.status === "SUCCESS" ? <StatusAlert tone="warning">No sticker records were returned.</StatusAlert> : null}
      </section>
    </PageFrame>
  );
}
