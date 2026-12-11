"use client";

import { useState } from "react";
import QRCode from "qrcode";
import type { TakaSticker } from "@/lib/finished-goods-types";

type StickerFormat = "BOTH" | "TEXT" | "QR";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

function textLabel(sticker: TakaSticker): string {
  const itemClass = sticker.itemCode.length > 22 ? "ts-line ts-line-sm" : "ts-line";
  const cutGrid = [0, 1].map((row) =>
    `<tr>${Array.from({ length: 5 }, (_, column) => {
      const index = row * 5 + column;
      return `<td>${index === 0 ? sticker.mtrs.toFixed(2) : ""}</td>`;
    }).join("")}</tr>`,
  ).join("");

  return `<section class="label-page text-sticker">
    <div class="${itemClass}">ITEM : ${escapeHtml(sticker.itemCode)}</div>
    <div class="ts-line">LOT NO : ${escapeHtml(sticker.lotNo)}</div>
    <div class="ts-line">TAKA NO : ${escapeHtml(sticker.takaNo)}</div>
    <div class="ts-line">SHADE NO : ${escapeHtml(sticker.colour)}</div>
    <div class="ts-mtr-wrap">
      <div class="ts-mtr-lbl">MTR :</div>
      <table class="ts-cut-grid"><tbody>${cutGrid}</tbody></table>
    </div>
  </section>`;
}

function qrLabel(sticker: TakaSticker, qrImage: string): string {
  return `<section class="label-page qr-sticker">
    <img src="${escapeHtml(qrImage)}" alt="${escapeHtml(sticker.barcode)}">
    <div class="qr-caption">${escapeHtml(sticker.barcode)}</div>
  </section>`;
}

function printDocument(stickers: readonly TakaSticker[], format: StickerFormat, qrImages: string[]): string {
  let qrIndex = 0;
  const pages = stickers.map((sticker) => {
    let labels = "";
    if (format === "BOTH" || format === "TEXT") labels += textLabel(sticker);
    if (format === "BOTH" || format === "QR") {
      labels += qrLabel(sticker, qrImages[qrIndex]);
      qrIndex += 1;
    }
    return labels;
  }).join("");

  return `<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8">
        <title>Print Taka Stickers</title>
        <style>
          @page { size: 72mm 48mm; margin: 0; }
          * { box-sizing: border-box; margin: 0; padding: 0; }
          html, body { width: 72mm; margin: 0; background: #fff; color: #000; font-family: Arial, Helvetica, sans-serif; }
          .label-page { width: 72mm; height: 48mm; overflow: hidden; break-after: page; page-break-after: always; break-inside: avoid; page-break-inside: avoid; }
          .label-page:last-child { break-after: auto; page-break-after: auto; }
          .text-sticker { padding: 3.6mm 4.2mm; display: flex; flex-direction: column; justify-content: space-between; }
          .ts-line { overflow: hidden; font-size: 10.8pt; font-weight: 800; line-height: 1.12; white-space: nowrap; text-overflow: ellipsis; }
          .ts-line-sm { font-size: 9.4pt; }
          .ts-mtr-wrap { display: flex; align-items: flex-end; justify-content: space-between; gap: 2mm; }
          .ts-mtr-lbl { padding-bottom: 0.9mm; font-size: 10.8pt; font-weight: 900; line-height: 1; white-space: nowrap; }
          .ts-cut-grid { width: 48.5mm; flex-shrink: 0; border-collapse: collapse; table-layout: fixed; }
          .ts-cut-grid td { height: 6.3mm; border: 0.4mm solid #000; font-size: 8.6pt; font-weight: 800; text-align: center; vertical-align: middle; }
          .qr-sticker { padding: 10mm 2mm; display: flex; flex-direction: column; align-items: center; justify-content: space-between; text-align: center; }
          .qr-sticker img { display: block; width: 19mm; height: 19mm; image-rendering: pixelated; }
          .qr-caption { width: 100%; font-size: 16.5pt; font-weight: 700; line-height: 1; letter-spacing: 0.2px; white-space: nowrap; text-align: center; }
          @media screen { body { width: auto; padding: 1rem; background: #f1f5f9; } .label-page { margin: 0 auto 1rem; background: #fff; outline: 1px solid #cbd5e1; } }
        </style>
      </head>
      <body>
        ${pages}
        <script>
          window.addEventListener("load", function () {
            window.addEventListener("afterprint", function () { window.close(); }, { once: true });
            window.focus();
            window.setTimeout(function () { window.print(); }, 150);
          }, { once: true });
        </script>
      </body>
    </html>`;
}

export default function TakaStickerPrinter({ stickers }: { stickers: readonly TakaSticker[] }) {
  const [format, setFormat] = useState<StickerFormat>("BOTH");
  const [isPrinting, setIsPrinting] = useState(false);
  const [error, setError] = useState("");

  async function printStickers() {
    if (!stickers.length || isPrinting) return;
    const printWindow = window.open("", "_blank", "width=760,height=620");
    if (!printWindow) {
      setError("Allow pop-ups for this site to print Taka stickers.");
      return;
    }

    setError("");
    setIsPrinting(true);
    printWindow.document.write("<!doctype html><title>Preparing stickers…</title><p>Preparing stickers for printing…</p>");
    printWindow.document.close();

    try {
      const qrImages = format === "TEXT"
        ? []
        : await Promise.all(stickers.map((sticker) => QRCode.toDataURL(sticker.barcode, {
            errorCorrectionLevel: "M",
            margin: 0,
            width: 500,
          })));
      printWindow.document.open();
      printWindow.document.write(printDocument(stickers, format, qrImages));
      printWindow.document.close();
    } catch (cause) {
      printWindow.close();
      console.error("Could not prepare Taka sticker print output.", cause);
      setError("Taka sticker labels could not be prepared for printing. Try again.");
    } finally {
      setIsPrinting(false);
    }
  }

  const labelCount = stickers.length * (format === "BOTH" ? 2 : 1);

  return (
    <div className="taka-sticker-printer">
      <label className="field">
        <span className="field-label">Taka sticker format</span>
        <select onChange={(event) => setFormat(event.currentTarget.value as StickerFormat)} value={format}>
          <option value="BOTH">Dual labels (text + QR)</option>
          <option value="TEXT">Text + cut grid only</option>
          <option value="QR">QR label only</option>
        </select>
      </label>
      <button className="button button-primary button-small" disabled={isPrinting || !stickers.length} onClick={printStickers} type="button">
        {isPrinting ? "Preparing…" : `Print ${stickers.length} Takas / ${labelCount} labels`}
      </button>
      {error ? <p className="notice notice-error" role="alert">{error}</p> : null}
    </div>
  );
}
